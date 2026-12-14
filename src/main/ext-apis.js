'use strict';
// Chrome-Schnittstellen, die weder Electron noch electron-chrome-extensions haben, die aber
// verbreitete Erweiterungen brauchen (z. B. Video DownloadHelper für Streams):
// - chrome.offscreen: unsichtbares Erweiterungs-Dokument (DOM, Audio, Blobs, Parser …)
// - chrome.declarativeNetRequest: Regeln für Anfragen (Header setzen/entfernen, blockieren, umleiten)
// - chrome.sidePanel: Einstellungen speichern; "open" öffnet die Seitenleiste als Tab
// Die Seite der Erweiterung (ext-preload.js) ruft das über 'lumen-ext:api' auf.
const { BrowserWindow } = require('electron');
const store = require('./store');
const hub = require('./webrequest');

let ses = null;
let openTab = () => {};
const offscreen = new Map(); // Erweiterungs-ID → BrowserWindow

// ---------- chrome.offscreen ----------
async function offscreenCreate(extId, opts) {
  if (offscreen.has(extId)) throw new Error('Only a single offscreen document may be created.');
  const url = new URL(String((opts && opts.url) || ''), `chrome-extension://${extId}/`).href;
  if (!url.startsWith(`chrome-extension://${extId}/`)) throw new Error('Invalid offscreen document URL');
  const w = new BrowserWindow({
    show: false, width: 800, height: 600, skipTaskbar: true,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
  });
  offscreen.set(extId, w);
  w.on('closed', () => { if (offscreen.get(extId) === w) offscreen.delete(extId); });
  try { await w.loadURL(url); } catch (err) { offscreen.delete(extId); if (!w.isDestroyed()) w.destroy(); throw err; }
}
function offscreenClose(extId) {
  const w = offscreen.get(extId);
  if (!w) throw new Error('No current offscreen document.');
  offscreen.delete(extId);
  if (!w.isDestroyed()) w.destroy();
}
function contexts(extId, filter) {
  const out = [];
  const w = offscreen.get(extId);
  if (w && !w.isDestroyed()) {
    out.push({ contextType: 'OFFSCREEN_DOCUMENT', contextId: `offscreen-${extId}`, documentUrl: w.webContents.getURL(), documentOrigin: `chrome-extension://${extId}`, frameId: 0, incognito: false, tabId: -1, windowId: -1 });
  }
  const types = filter && Array.isArray(filter.contextTypes) ? filter.contextTypes : null;
  return types ? out.filter((c) => types.includes(c.contextType)) : out;
}

// ---------- chrome.declarativeNetRequest ----------
const sessionRules = new Map(); // ext → Regeln
const RT = { mainFrame: 'main_frame', subFrame: 'sub_frame', stylesheet: 'stylesheet', script: 'script', image: 'image', font: 'font', object: 'object', xhr: 'xmlhttprequest', ping: 'ping', cspReport: 'csp_report', media: 'media', webSocket: 'websocket', other: 'other' };
function dynamicRules(extId) {
  if (!store.data.extDnr || typeof store.data.extDnr !== 'object') store.data.extDnr = {};
  return store.data.extDnr[extId] || [];
}
const esc = (x) => x.replace(/[.+?${}()|[\]\\]/g, '\\$&');
const reCache = new Map();
function urlFilterRe(f, caseSensitive) {
  const key = (caseSensitive ? '1' : '0') + f;
  if (reCache.has(key)) return reCache.get(key);
  let s = f;
  let pre = '';
  let post = '';
  if (s.startsWith('||')) { pre = '^[a-z][a-z0-9+.-]*://([^/?#]*\\.)?'; s = s.slice(2); }
  else if (s.startsWith('|')) { pre = '^'; s = s.slice(1); }
  if (s.endsWith('|')) { post = '$'; s = s.slice(0, -1); }
  const body = s.split('*').map((part) => part.split('^').map(esc).join('(?:[^a-zA-Z0-9_\\-.%]|$)')).join('.*');
  let re = null;
  try { re = new RegExp(pre + body + post, caseSensitive ? '' : 'i'); } catch (_) { /* ungültig */ }
  reCache.set(key, re);
  return re;
}
const hostIn = (host, list) => !!host && list.some((d) => host === d || host.endsWith('.' + d));
function hostOf(u) { try { return new URL(u).hostname; } catch (_) { return ''; } }
function matches(rule, d) {
  const c = rule.condition || {};
  const url = d.url;
  const host = hostOf(url);
  const type = RT[d.resourceType] || 'other';
  if (c.urlFilter) { const re = urlFilterRe(String(c.urlFilter), c.isUrlFilterCaseSensitive); if (!re || !re.test(url)) return false; }
  if (c.regexFilter) {
    let re = reCache.get('re:' + c.regexFilter);
    if (re === undefined) { try { re = new RegExp(c.regexFilter, c.isUrlFilterCaseSensitive ? '' : 'i'); } catch (_) { re = null; } reCache.set('re:' + c.regexFilter, re); }
    if (!re || !re.test(url)) return false;
  }
  const doms = c.requestDomains || c.domains;
  if (Array.isArray(doms) && !hostIn(host, doms)) return false;
  const exDoms = c.excludedRequestDomains || c.excludedDomains;
  if (Array.isArray(exDoms) && hostIn(host, exDoms)) return false;
  const init = d.referrer ? hostOf(d.referrer) : '';
  if (Array.isArray(c.initiatorDomains) && !hostIn(init, c.initiatorDomains)) return false;
  if (Array.isArray(c.excludedInitiatorDomains) && hostIn(init, c.excludedInitiatorDomains)) return false;
  if (Array.isArray(c.resourceTypes) && !c.resourceTypes.includes(type)) return false;
  if (!Array.isArray(c.resourceTypes) && type === 'main_frame' && !Array.isArray(c.excludedResourceTypes)) return false; // Chrome: ohne Angabe kein main_frame
  if (Array.isArray(c.excludedResourceTypes) && c.excludedResourceTypes.includes(type)) return false;
  if (Array.isArray(c.requestMethods) && !c.requestMethods.includes(String(d.method).toLowerCase())) return false;
  if (Array.isArray(c.excludedRequestMethods) && c.excludedRequestMethods.includes(String(d.method).toLowerCase())) return false;
  const tab = typeof d.webContentsId === 'number' ? d.webContentsId : -1;
  if (Array.isArray(c.tabIds) && !c.tabIds.includes(tab)) return false;
  if (Array.isArray(c.excludedTabIds) && c.excludedTabIds.includes(tab)) return false;
  return true;
}
function allRules() {
  const out = [];
  for (const [ext, rules] of sessionRules) for (const r of rules) out.push(r);
  if (store.data.extDnr) for (const rules of Object.values(store.data.extDnr)) for (const r of rules || []) out.push(r);
  return out.sort((a, b) => (b.priority || 1) - (a.priority || 1));
}
function applyHeaderOps(headers, ops, isResponse) {
  const h = { ...headers };
  const find = (name) => Object.keys(h).find((k) => k.toLowerCase() === String(name).toLowerCase());
  for (const op of ops || []) {
    const k = find(op.header);
    if (op.operation === 'remove') { if (k) delete h[k]; continue; }
    if (op.operation === 'set') { if (k) delete h[k]; h[op.header] = isResponse ? [String(op.value)] : String(op.value); continue; }
    if (op.operation === 'append') {
      if (!k) h[op.header] = isResponse ? [String(op.value)] : String(op.value);
      else if (isResponse) h[k] = [].concat(h[k], String(op.value));
      else h[k] = `${h[k]}, ${op.value}`;
    }
  }
  return h;
}
function onBeforeRequest(d, next) {
  for (const r of allRules()) {
    const t = r.action && r.action.type;
    if (t !== 'block' && t !== 'redirect' && t !== 'allow' && t !== 'upgradeScheme') continue;
    if (!matches(r, d)) continue;
    if (t === 'allow') return next({});
    if (t === 'block') return next({ cancel: true });
    if (t === 'upgradeScheme' && d.url.startsWith('http:')) return next({ redirectURL: 'https:' + d.url.slice(5) });
    if (t === 'redirect') {
      const rd = r.action.redirect || {};
      if (rd.url) return next({ redirectURL: rd.url });
      if (rd.regexSubstitution && r.condition && r.condition.regexFilter) {
        try { return next({ redirectURL: d.url.replace(new RegExp(r.condition.regexFilter), rd.regexSubstitution.replace(/\\(\d)/g, '$$$1')) }); } catch (_) { /* weiter */ }
      }
    }
  }
  next({});
}
function onBeforeSendHeaders(d, next) {
  if (process.env.LUMEN_SELFTEST && /echo-headers|blocked-by-rule|m3u8|\.ts$/.test(d.url)) console.log('[ext] dnr sieht', d.resourceType, d.webContentsId, d.url);
  let h = null;
  for (const r of allRules()) {
    if (!r.action || r.action.type !== 'modifyHeaders' || !r.action.requestHeaders || !matches(r, d)) continue;
    h = applyHeaderOps(h || d.requestHeaders, r.action.requestHeaders, false);
  }
  next(h ? { requestHeaders: h } : {});
}
function onHeadersReceived(d, next) {
  let h = null;
  for (const r of allRules()) {
    if (!r.action || r.action.type !== 'modifyHeaders' || !r.action.responseHeaders || !matches(r, d)) continue;
    h = applyHeaderOps(h || d.responseHeaders || {}, r.action.responseHeaders, true);
  }
  next(h ? { responseHeaders: h } : {});
}
let hooked = false;
function syncHooks() {
  const any = allRules().length > 0;
  if (any && !hooked) {
    hub.addHandler('onBeforeRequest', onBeforeRequest);
    hub.addHandler('onBeforeSendHeaders', onBeforeSendHeaders);
    hub.addHandler('onHeadersReceived', onHeadersReceived);
    hooked = true;
  } else if (!any && hooked) {
    hub.removeHandler('onBeforeRequest', onBeforeRequest);
    hub.removeHandler('onBeforeSendHeaders', onBeforeSendHeaders);
    hub.removeHandler('onHeadersReceived', onHeadersReceived);
    hooked = false;
  }
}
function updateRules(list, opts, extId) {
  const o = opts || {};
  const rm = new Set([].concat(o.removeRuleIds || []));
  const add = [].concat(o.addRules || []);
  const out = list.filter((r) => !rm.has(r.id));
  for (const r of add) {
    if (typeof r.id !== 'number') throw new Error('Rule with invalid id');
    if (out.some((x) => x.id === r.id)) throw new Error(`Rule with id ${r.id} does not have a unique ID.`);
    out.push({ ...r, __ext: extId });
  }
  return out;
}
const strip = (rules) => rules.map(({ __ext, ...r }) => r);
const filterIds = (rules, f) => (f && Array.isArray(f.ruleIds) ? rules.filter((r) => f.ruleIds.includes(r.id)) : rules);

// ---------- chrome.sidePanel ----------
const panel = new Map(); // ext → { options, behavior }

async function call(extId, ns, op, arg) {
  if (ns === 'offscreen') {
    if (op === 'createDocument') return offscreenCreate(extId, arg);
    if (op === 'closeDocument') return offscreenClose(extId);
    if (op === 'hasDocument') return offscreen.has(extId);
    if (op === 'getContexts') return contexts(extId, arg);
  }
  if (ns === 'dnr') {
    if (op === 'updateSessionRules') { sessionRules.set(extId, updateRules(sessionRules.get(extId) || [], arg, extId)); syncHooks(); return undefined; }
    if (op === 'getSessionRules') return strip(filterIds(sessionRules.get(extId) || [], arg));
    if (op === 'updateDynamicRules') {
      const next = updateRules(dynamicRules(extId), arg, extId);
      store.data.extDnr[extId] = next;
      store.save();
      syncHooks();
      return undefined;
    }
    if (op === 'getDynamicRules') return strip(filterIds(dynamicRules(extId), arg));
    if (op === 'getAvailableStaticRuleCount') return 30000;
    if (op === 'getEnabledRulesets') return [];
    if (op === 'updateEnabledRulesets' || op === 'updateStaticRules' || op === 'setExtensionActionOptions') return undefined;
    if (op === 'isRegexSupported') { try { new RegExp(arg && arg.regex); return { isSupported: true }; } catch (_) { return { isSupported: false, reason: 'syntaxError' }; } }
    if (op === 'getMatchedRules') return { rulesMatchedInfo: [] };
    if (op === 'testMatchOutcome') return { matchedRules: [] };
  }
  if (ns === 'sidePanel') {
    const p = panel.get(extId) || { options: {}, behavior: { openPanelOnActionClick: false } };
    panel.set(extId, p);
    if (op === 'setOptions') { Object.assign(p.options, arg || {}); return undefined; }
    if (op === 'getOptions') return { ...p.options };
    if (op === 'setPanelBehavior') { Object.assign(p.behavior, arg || {}); return undefined; }
    if (op === 'getPanelBehavior') return { ...p.behavior };
    if (op === 'open') {
      const pathName = p.options.path;
      if (pathName) openTab(new URL(pathName, `chrome-extension://${extId}/`).href);
      return undefined;
    }
  }
  throw new Error(`Nicht unterstützt: ${ns}.${op}`);
}

function init(o) {
  ses = o.session;
  openTab = o.openTab || openTab;
  syncHooks(); // gespeicherte dynamische Regeln gelten sofort
}
function forget(extId) {
  sessionRules.delete(extId);
  if (store.data.extDnr) delete store.data.extDnr[extId];
  const w = offscreen.get(extId);
  if (w && !w.isDestroyed()) w.destroy();
  offscreen.delete(extId);
  syncHooks();
}

module.exports = { init, call, forget, contexts };
