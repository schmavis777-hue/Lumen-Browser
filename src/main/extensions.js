'use strict';
// Chrome-Erweiterungen
// - electron-chrome-extensions ergänzt die Chrome-Schnittstellen, die Electron selbst nicht hat
//   (chrome.tabs, chrome.windows, chrome.action mit Popups und Badges, chrome.contextMenus,
//   chrome.webNavigation, chrome.cookies, chrome.notifications, chrome.commands …)
// - electron-chrome-web-store macht den Chrome Web Store benutzbar: "Hinzufügen" direkt auf der
//   Store-Seite, Installation per ID/Link und automatische Updates.
// Lumen selbst merkt sich nur, welche Erweiterungen ausgeschaltet sind, und verwaltet entpackte.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, dialog, ipcMain, session, shell, webContents: WC } = require('electron');
// Muss vor app.ready geladen werden (registriert das crx://-Schema für die Toolbar-Icons)
const { ElectronChromeExtensions } = require('electron-chrome-extensions');

// electron-chrome-web-store lädt Erweiterungen und Updates mit Node.js-fetch. Das kennt weder die
// Windows-Zertifikate noch den System-Proxy: Mit Antivirus-Webschutz oder Firmen-Proxy (eigenes
// Zertifikat) scheitert es mit "fetch failed". Darum über das Netzwerk des Browsers (Chromium) laden.
// Muss vor dem require der Bibliothek stehen, weil sie fetch beim Laden übernimmt.
const nodeFetch = globalThis.fetch;
let fetchViaBrowser = 0;
globalThis.fetch = function lumenFetch(input, init) {
  const url = typeof input === 'string' ? input : (input && (input.url || input.href)) || '';
  if (/^https?:/i.test(String(url)) && app.isReady()) {
    fetchViaBrowser++;
    return (ses || session.fromPartition('persist:lumen')).fetch(input, init);
  }
  return nodeFetch(input, init);
};
const cws = require('electron-chrome-web-store');
const store = require('./store');
const hub = require('./webrequest');
const extApis = require('./ext-apis');

let ses = null;
let dir = null;
let crx = null;
let getWin = () => null;
let send = () => {};
let tt = (s) => s;
let ui = null; // Callbacks der Oberfläche (Tabs anlegen/wählen/schliessen)
const pendingTabs = new Map();
let reqSeq = 0;

const api = () => ses.extensions || ses;
function stripBom(s) { return s.replace(/^﻿/, ''); }
function readManifest(p) { return JSON.parse(stripBom(fs.readFileSync(path.join(p, 'manifest.json'), 'utf8'))); }
function data() {
  if (!store.data.extensions || typeof store.data.extensions !== 'object') store.data.extensions = {};
  if (!Array.isArray(store.data.extDisabled)) store.data.extDisabled = [];
  if (!store.data.extState || typeof store.data.extState !== 'object') store.data.extState = {};
  return store.data;
}

// ---------- Lebenszyklus (onInstalled / onStartup / Kontextmenüs merken), siehe ext-preload.js ----------
const startedThisRun = new Set();
function lifecycleStart(id, version) {
  if (typeof id !== 'string' || !/^[a-p]{32}$/.test(id)) return null;
  const st = data().extState[id] || null;
  let reason = null;
  let previousVersion = null;
  if (!st) reason = 'install';
  else if (st.version !== version) { reason = 'update'; previousVersion = st.version; }
  const first = !startedThisRun.has(id);
  startedThisRun.add(id);
  data().extState[id] = { version: String(version || ''), menus: reason ? [] : (st && st.menus) || [] };
  store.save();
  if (reason) return { reason, previousVersion };
  return first ? { menus: (st && st.menus) || [], startup: true } : {};
}
function lifecycleMenus(id, list) {
  if (typeof id !== 'string' || !data().extState[id] || !Array.isArray(list)) return;
  data().extState[id].menus = list.slice(0, 200);
  store.save();
}
// ---------- chrome.downloads ----------
const dls = new Map(); // id → { item, ext, start }
const pendingDl = [];
let dlSeq = 0;
const hasPerm = (id, perm) => { try { return [].concat((api().getExtension(id) || {}).manifest.permissions || []).includes(perm); } catch (_) { return false; } };
function dlInfo(id) {
  const d = dls.get(id);
  if (!d) return null;
  const it = d.item;
  let state = 'in_progress';
  try { state = it.getState() === 'completed' ? 'complete' : it.getState() === 'progressing' ? 'in_progress' : 'interrupted'; } catch (_) { /* weg */ }
  const savePath = (() => { try { return it.getSavePath(); } catch (_) { return ''; } })();
  return {
    id, url: d.url, finalUrl: (() => { try { return it.getURL(); } catch (_) { return d.url; } })(), referrer: '',
    filename: savePath, incognito: false, danger: 'safe', mime: (() => { try { return it.getMimeType(); } catch (_) { return ''; } })(),
    startTime: new Date(d.start).toISOString(), endTime: state === 'complete' ? new Date().toISOString() : undefined,
    state, paused: (() => { try { return it.isPaused(); } catch (_) { return false; } })(), canResume: (() => { try { return it.canResume(); } catch (_) { return false; } })(),
    error: state === 'interrupted' ? (d.cancelled ? 'USER_CANCELED' : 'NETWORK_FAILED') : undefined,
    bytesReceived: (() => { try { return it.getReceivedBytes(); } catch (_) { return 0; } })(),
    totalBytes: (() => { try { return it.getTotalBytes(); } catch (_) { return -1; } })(),
    fileSize: (() => { try { return it.getTotalBytes(); } catch (_) { return -1; } })(),
    exists: state === 'complete' ? fs.existsSync(savePath) : true, byExtensionId: d.ext
  };
}
function safeName(name) {
  return String(name || '').split(/[\\/]+/).map((x) => x.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/^\.+$/, '_')).filter(Boolean).join(path.sep);
}
function onWillDownload(_e, item) {
  const chain = (() => { try { return item.getURLChain(); } catch (_) { return [item.getURL()]; } })();
  const i = pendingDl.findIndex((p) => chain.includes(p.url) || p.url === item.getURL());
  if (process.env.LUMEN_SELFTEST) console.log('[ext] will-download', item.getURL(), 'pending:', pendingDl.length, 'match:', i);
  if (i < 0) return;
  const p = pendingDl.splice(i, 1)[0];
  if (p.filename && !p.saveAs) {
    const target = path.join(app.getPath('downloads'), safeName(p.filename));
    try { fs.mkdirSync(path.dirname(target), { recursive: true }); } catch (_) { /* egal */ }
    let final = target;
    if (p.conflictAction !== 'overwrite') {
      const ext = path.extname(target), stem = target.slice(0, target.length - ext.length);
      for (let n = 1; fs.existsSync(final) && n < 1000; n++) final = `${stem} (${n})${ext}`;
    }
    item.setSavePath(final);
  }
  const id = ++dlSeq;
  dls.set(id, { item, ext: p.ext, url: p.url, start: Date.now() });
  clearTimeout(p.timer);
  p.resolve(id);
}
async function dlOp(extId, op, arg) {
  if (process.env.LUMEN_SELFTEST) console.log('[ext] downloads.' + op, extId, JSON.stringify(arg || null).slice(0, 200));
  if (!hasPerm(extId, 'downloads')) throw new Error('Permission "downloads" fehlt');
  const ids = (q) => {
    q = q || {};
    let list = [...dls.keys()].filter((id) => dls.get(id).ext === extId);
    if (typeof q.id === 'number') list = list.filter((x) => x === q.id);
    if (Array.isArray(q.idList)) list = list.filter((x) => q.idList.includes(x));
    if (q.state) list = list.filter((x) => (dlInfo(x) || {}).state === q.state);
    if (q.url) list = list.filter((x) => dls.get(x).url === q.url);
    if (q.limit) list = list.slice(-q.limit);
    return list;
  };
  const item = (id) => { const d = dls.get(id); if (!d || d.ext !== extId) throw new Error('Unbekannter Download'); return d; };
  switch (op) {
    case 'download': {
      const o = arg || {};
      if (!o.url || !/^(https?|data|file):/i.test(o.url)) throw new Error('Ungültige URL');
      return new Promise((resolve, reject) => {
        const p = { url: o.url, filename: o.filename, saveAs: !!o.saveAs, conflictAction: o.conflictAction, ext: extId, resolve };
        p.timer = setTimeout(() => { const i = pendingDl.indexOf(p); if (i >= 0) pendingDl.splice(i, 1); reject(new Error('Download startete nicht')); }, 30000);
        pendingDl.push(p);
        const headers = {};
        (o.headers || []).forEach((h) => { if (h && h.name) headers[h.name] = h.value; });
        try {
          // Über einen Tab herunterladen (session.downloadURL löst in Electron 44 kein will-download aus)
          let host = lastTabId ? WC.fromId(lastTabId) : null;
          if (!host || host.isDestroyed() || host.session !== ses) host = WC.getAllWebContents().find((w) => !w.isDestroyed() && w.session === ses && w.getType() === 'webview') || null;
          const opts = Object.keys(headers).length ? { headers } : undefined;
          if (host) host.downloadURL(o.url, opts); else if (opts) ses.downloadURL(o.url, opts); else ses.downloadURL(o.url);
          if (process.env.LUMEN_SELFTEST) console.log('[ext] downloadURL gestartet', o.url);
        } catch (err) {
          if (process.env.LUMEN_SELFTEST) console.log('[ext] downloadURL Fehler', String(err)); clearTimeout(p.timer); pendingDl.splice(pendingDl.indexOf(p), 1); reject(err); }
      });
    }
    case 'search': return ids(arg).map(dlInfo).filter(Boolean);
    case 'pause': item(arg).item.pause(); return undefined;
    case 'resume': item(arg).item.resume(); return undefined;
    case 'cancel': { const d = item(arg); d.cancelled = true; d.item.cancel(); return undefined; }
    case 'open': shell.openPath(item(arg).item.getSavePath()); return undefined;
    case 'show': shell.showItemInFolder(item(arg).item.getSavePath()); return undefined;
    case 'showDefaultFolder': shell.openPath(app.getPath('downloads')); return undefined;
    case 'removeFile': { const f = item(arg).item.getSavePath(); fs.rmSync(f, { force: true }); return undefined; }
    case 'erase': { const l = ids(arg); l.forEach((x) => dls.delete(x)); return l; }
    case 'getFileIcon': { try { const f = item(arg).item.getSavePath(); return (await app.getFileIcon(f)).toDataURL(); } catch (_) { return undefined; } }
    case 'acceptDanger': return undefined;
    default: throw new Error('Nicht unterstützt: downloads.' + op);
  }
}

// ---------- chrome.webRequest (Beobachter) ----------
// Lumen reicht die Netzwerk-Ereignisse selbst an Erweiterungen weiter (Electron tut es nicht, sobald die
// App eigene Netzwerk-Filter hat; electron-chrome-extensions ersetzt onHeadersReceived sogar durch ein
// Ereignis, das nie feuert). Blockieren durch Erweiterungen ist nicht möglich, Beobachten schon –
// das reicht z. B. Video DownloadHelper, um Videos zu erkennen.
const wrSubs = new Map(); // key → { ext, events:Set, kind:'sw'|'wc', versionId, scope, wcId, queue, starting }
const swStatus = new Map(); // versionId → runningStatus
const WR_TYPE = { mainFrame: 'main_frame', subFrame: 'sub_frame', stylesheet: 'stylesheet', script: 'script', image: 'image', font: 'font', object: 'object', xhr: 'xmlhttprequest', ping: 'ping', cspReport: 'csp_report', media: 'media', webSocket: 'websocket', other: 'other' };
function headerArr(h) {
  const out = [];
  for (const [name, v] of Object.entries(h || {})) for (const value of [].concat(v)) out.push({ name, value: String(value) });
  return out;
}
function toChromeDetails(d) {
  let frameId = 0;
  let parentFrameId = -1;
  if (d.resourceType !== 'mainFrame') {
    try {
      const f = d.frame;
      if (f && f.parent) { frameId = f.frameTreeNodeId; parentFrameId = f.parent.parent ? f.parent.frameTreeNodeId : 0; }
    } catch (_) { /* Frame weg */ }
  }
  const o = {
    requestId: String(d.id), url: d.url, method: d.method, frameId, parentFrameId,
    tabId: typeof d.webContentsId === 'number' ? d.webContentsId : -1,
    type: WR_TYPE[d.resourceType] || 'other', timeStamp: d.timestamp || Date.now(),
    frameType: frameId === 0 ? 'outermost_frame' : 'sub_frame', documentLifecycle: 'active'
  };
  if (d.referrer) { try { o.initiator = new URL(d.referrer).origin; } catch (_) { /* egal */ } }
  if (d.statusCode) { o.statusCode = d.statusCode; o.statusLine = d.statusLine || ''; }
  if (d.ip) o.ip = d.ip;
  if (typeof d.fromCache === 'boolean') o.fromCache = d.fromCache;
  if (d.redirectURL) o.redirectUrl = d.redirectURL;
  if (d.error) o.error = d.error;
  if (d.responseHeaders) o.responseHeaders = headerArr(d.responseHeaders);
  if (d.requestHeaders) o.requestHeaders = headerArr(d.requestHeaders);
  return o;
}
// URL-Muster der Erweiterungen (wie in Chrome; Port wird ignoriert)
const patCache = new Map();
function patRe(p) {
  if (patCache.has(p)) return patCache.get(p);
  let re = null;
  const esc = (x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  if (p === '<all_urls>') re = /^(https?|wss?|ftp|file|data):/;
  else {
    const m = /^(\*|https?|wss?|ftp|file|urn):\/\/([^/]*)(\/.*)?$/.exec(p);
    if (m) {
      const sch = m[1] === '*' ? '(https?|wss?)' : m[1];
      const host = m[2];
      let h;
      if (host === '*' || host === '') h = '[^/]*';
      else if (host.startsWith('*.')) h = '([^/]*\\.)?' + esc(host.slice(2)) + '(:\\d+)?';
      else h = esc(host) + (host.includes(':') ? '' : '(:\\d+)?');
      re = new RegExp('^' + sch + '://' + h + (m[3] || '/*').split('*').map(esc).join('.*') + '$');
    }
  }
  patCache.set(p, re);
  return re;
}
function filterMatches(f, det) {
  if (!f) return true;
  if (Array.isArray(f.types) && f.types.length && !f.types.includes(det.type)) return false;
  if (typeof f.tabId === 'number' && f.tabId !== det.tabId) return false;
  if (Array.isArray(f.urls) && f.urls.length) return f.urls.some((p) => { const re = patRe(String(p)); return re && re.test(det.url); });
  return true;
}
function updateDemand() {
  const ev = new Set();
  for (const sub of wrSubs.values()) for (const e of Object.keys(sub.filters)) ev.add(e);
  hub.setDemand('ext', [...ev]);
}
// filters: { Ereignis: [ { urls, types, tabId }, … ] } – Ereignisse ohne Listener fehlen
function wrSubscribe(key, info, filters) {
  const old = wrSubs.get(key);
  const sub = old || { queue: [], starting: null };
  const clean = {};
  if (filters && typeof filters === 'object' && !Array.isArray(filters)) {
    for (const [e, list] of Object.entries(filters)) if (Array.isArray(list) && list.length) clean[e] = list.slice(0, 50);
  } else if (Array.isArray(filters)) {
    for (const e of filters) clean[e] = [null];
  }
  Object.assign(sub, info, { filters: clean });
  if (!Object.keys(clean).length) wrSubs.delete(key); else wrSubs.set(key, sub);
  updateDemand();
}
function wrDeliver(sub, event, det) {
  if (sub.kind === 'wc') {
    const wc = WC.fromId(sub.wcId);
    if (!wc || wc.isDestroyed()) { wrSubs.delete(sub.key); return; }
    wc.send('lumen-ext:wr', event, det);
    return;
  }
  if (swStatus.get(sub.versionId) === 'running') {
    try { const sw = ses.serviceWorkers.getWorkerFromVersionID(sub.versionId); if (sw) { sw.send('lumen-ext:wr', event, det); return; } } catch (_) { /* neu starten */ }
  }
  // Service Worker schläft: wecken (wie Chrome) und die Ereignisse nachliefern
  if (sub.queue.length < 300) sub.queue.push([event, det]);
  if (sub.starting) return;
  sub.starting = ses.serviceWorkers.startWorkerForScope(sub.scope).then((sw) => {
    sub.versionId = sw.versionId;
    const q = sub.queue.splice(0);
    q.forEach(([e, x]) => sw.send('lumen-ext:wr', e, x));
  }).catch(() => { sub.queue.length = 0; }).finally(() => { sub.starting = null; });
}
hub.observe('ext', (event, d) => {
  if (!wrSubs.size || !ses) return;
  if (/^(chrome-extension|devtools|chrome):/.test(d.url)) return;
  let det = null;
  for (const sub of wrSubs.values()) {
    const fl = sub.filters[event];
    if (!fl) continue;
    if (d.referrer && d.referrer.startsWith('chrome-extension://') && !d.referrer.startsWith(`chrome-extension://${sub.ext}/`)) continue;
    if (!det) det = toChromeDetails(d);
    if (!fl.some((f) => filterMatches(f, det))) continue; // nur senden, was die Erweiterung wirklich will
    try { wrDeliver(sub, event, det); } catch (err) { console.error('[ext] webRequest', err); }
  }
});

const API_PERM = { offscreen: ['offscreen'], dnr: ['declarativeNetRequest', 'declarativeNetRequestWithHostAccess', 'declarativeNetRequestFeedback'], sidePanel: ['sidePanel'] };
function apiCall(id, ns, op, arg) {
  const need = API_PERM[ns];
  if (!need || !need.some((p) => hasPerm(id, p))) throw new Error(`Permission für ${ns} fehlt`);
  return extApis.call(id, ns, op, arg);
}

const hookedWorkers = new WeakSet();
function setupLifecycle() {
  // MV2-Hintergrundseiten (Frames) melden sich über ipcMain, Service Worker über ihr eigenes ipc
  const fromExt = (wc, id) => { try { return wc.session === ses && new URL(wc.getURL()).hostname === id; } catch (_) { return false; } };
  ipcMain.handle('lumen-ext:start', (e, id, version) => (fromExt(e.sender, id) ? lifecycleStart(id, version) : null));
  ipcMain.on('lumen-ext:menus', (e, id, list) => { if (fromExt(e.sender, id)) lifecycleMenus(id, list); });
  ipcMain.handle('lumen-ext:dl', (e, id, op, arg) => { if (!fromExt(e.sender, id)) throw new Error('Nicht erlaubt'); return dlOp(id, op, arg); });
  ipcMain.handle('lumen-ext:api', (e, id, ns, op, arg) => { if (!fromExt(e.sender, id)) throw new Error('Nicht erlaubt'); return apiCall(id, ns, op, arg); });
  ipcMain.on('lumen-ext:wr-sub', (e, id, events) => {
    if (!fromExt(e.sender, id) || !hasPerm(id, 'webRequest')) return;
    const key = `${id}|wc|${e.sender.id}`;
    if (!wrSubs.has(key)) e.sender.once('destroyed', () => { wrSubs.delete(key); updateDemand(); });
    wrSubscribe(key, { key, ext: id, kind: 'wc', wcId: e.sender.id }, events);
  });
  ses.on('will-download', onWillDownload);
  ses.serviceWorkers.on('running-status-changed', ({ versionId, runningStatus }) => {
    swStatus.set(versionId, runningStatus);
    if (runningStatus !== 'starting') return;
    let sw = null;
    try { sw = ses.serviceWorkers.getWorkerFromVersionID(versionId); } catch (_) { return; }
    if (!sw || hookedWorkers.has(sw) || !String(sw.scope).startsWith('chrome-extension://')) return;
    hookedWorkers.add(sw);
    const own = (id) => { try { return new URL(sw.scope).hostname === id; } catch (_) { return false; } };
    sw.ipc.handle('lumen-ext:start', (_e, id, version) => (own(id) ? lifecycleStart(id, version) : null));
    sw.ipc.on('lumen-ext:menus', (_e, id, list) => { if (own(id)) lifecycleMenus(id, list); });
    sw.ipc.handle('lumen-ext:dl', (_e, id, op, arg) => { if (!own(id)) throw new Error('Nicht erlaubt'); return dlOp(id, op, arg); });
    sw.ipc.handle('lumen-ext:api', (_e, id, ns, op, arg) => { if (!own(id)) throw new Error('Nicht erlaubt'); return apiCall(id, ns, op, arg); });
    sw.ipc.on('lumen-ext:wr-sub', (_e, id, events) => {
      if (!own(id) || !hasPerm(id, 'webRequest')) return;
      const key = `${id}|sw`;
      wrSubscribe(key, { key, ext: id, kind: 'sw', versionId, scope: sw.scope }, events);
    });
  });
  const pre = path.join(__dirname, 'ext-preload.js');
  ses.registerPreloadScript({ id: 'lumen-ext-sw', type: 'service-worker', filePath: pre });
  ses.registerPreloadScript({ id: 'lumen-ext-frame', type: 'frame', filePath: pre });
}
const isDisabled = (id) => data().extDisabled.includes(id);
function setDisabled(id, off) {
  const d = data();
  d.extDisabled = d.extDisabled.filter((x) => x !== id);
  if (off) d.extDisabled.push(id);
  store.save();
}

function localize(p, m, s) {
  if (typeof s !== 'string') return s || '';
  const mm = /^__MSG_(.+)__$/.exec(s);
  if (!mm) return s;
  const en = (store.data.settings || {}).lang === 'en';
  const locales = (en ? ['en', 'en_US', 'en_GB'] : ['de', 'de_CH', 'de_DE']).concat([m.default_locale, 'en', 'en_US']).filter(Boolean);
  for (const l of locales) {
    try {
      const msgs = JSON.parse(stripBom(fs.readFileSync(path.join(p, '_locales', l, 'messages.json'), 'utf8')));
      const k = Object.keys(msgs).find((x) => x.toLowerCase() === mm[1].toLowerCase());
      if (k && msgs[k].message) return msgs[k].message;
    } catch (_) { /* nächste Sprache */ }
  }
  return s;
}

function iconData(p, m) {
  const action = m.action || m.browser_action || m.page_action || {};
  let icons = m.icons || {};
  if (action.default_icon) icons = typeof action.default_icon === 'string' ? { 32: action.default_icon } : { ...icons, ...action.default_icon };
  const sizes = Object.keys(icons).map(Number).filter((n) => !isNaN(n)).sort((a, b) => a - b);
  const pick = sizes.find((n) => n >= 32) || sizes[sizes.length - 1];
  if (!pick) return null;
  try {
    const file = path.join(p, String(icons[pick]).replace(/^\//, ''));
    const ext = path.extname(file).toLowerCase();
    const mime = ext === '.svg' ? 'image/svg+xml' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
    return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
  } catch (_) { return null; }
}

const verCmp = (a, b) => {
  const pa = String(a).split(/[._]/).map(Number), pb = String(b).split(/[._]/).map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
  return 0;
};

// Store-Erweiterungen liegen in <dir>/<id>/<version>_0/
function discoverStore() {
  const out = {};
  let ids = [];
  try { ids = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && /^[a-p]{32}$/.test(e.name)).map((e) => e.name); } catch (_) { return out; }
  for (const id of ids) {
    let best = null;
    try {
      for (const v of fs.readdirSync(path.join(dir, id), { withFileTypes: true })) {
        if (!v.isDirectory() || !fs.existsSync(path.join(dir, id, v.name, 'manifest.json'))) continue;
        if (!best || verCmp(v.name, best) > 0) best = v.name;
      }
    } catch (_) { /* kaputt */ }
    if (best) out[id] = path.join(dir, id, best);
  }
  return out;
}

// Frühere Lumen-Versionen legten Store-Erweiterungen direkt in <dir>/<id>/ ab.
// Für die automatischen Updates braucht es das Chrome-Layout <id>/<version>_0/.
function migrateOldLayout() {
  const d = data();
  for (const [key, e] of Object.entries(d.extensions)) {
    if (e.source !== 'store' || !e.storeId) continue;
    const old = path.join(dir, e.storeId);
    try {
      if (fs.existsSync(path.join(old, 'manifest.json'))) {
        const ver = (readManifest(old).version || '0') + '_0';
        const tmp = path.join(dir, e.storeId + '.migrate');
        fs.rmSync(tmp, { recursive: true, force: true });
        fs.renameSync(old, tmp);
        fs.mkdirSync(old, { recursive: true });
        fs.renameSync(tmp, path.join(old, ver));
      }
    } catch (err) { console.error('[ext] migrate', err); }
    if (e.enabled === false) setDisabled(e.storeId, true);
    delete d.extensions[key];
  }
  store.save();
}

async function loadPath(p, opts) {
  return api().loadExtension(p, { allowFileAccess: true, ...(opts || {}) });
}

async function startWorker(ext) {
  // MV3-Hintergrund (Service Worker) sofort starten, damit Toolbar-Knopf und Kontextmenü da sind
  try {
    const m = ext.manifest || {};
    if (m.manifest_version === 3 && m.background && m.background.service_worker) {
      await ses.serviceWorkers.startWorkerForScope(ext.url);
    }
  } catch (err) { console.warn('[ext] worker', ext.name, err && err.message); }
}

// ---------- Start ----------
async function init(o) {
  ses = o.session;
  getWin = o.getWin;
  send = o.send;
  tt = o.tt || tt;
  dir = path.join(o.userData, 'extensions');
  fs.mkdirSync(dir, { recursive: true });
  data();

  crx = new ElectronChromeExtensions({
    session: ses,
    createTab: (details) => createTab(details),
    selectTab: (tab) => { if (ui) ui.select(tab.id); },
    removeTab: (tab) => { if (ui) ui.remove(tab.id); },
    createWindow: async (details) => {
      // Lumen hat ein Fenster mit Tabs: neue "Fenster" werden zu Tabs
      const urls = [].concat(details.url || []);
      for (const u of urls.length ? urls : ['about:blank']) await createTab({ url: u, active: details.focused !== false });
      return getWin();
    },
    removeWindow: () => {},
    requestPermissions: async (extension, permissions) => {
      const w = getWin();
      const list = [].concat(permissions.permissions || [], permissions.origins || []).join(', ');
      const r = await dialog.showMessageBox(w, {
        type: 'question', buttons: [tt('Erlauben'), tt('Ablehnen')], defaultId: 0, cancelId: 1,
        title: extension.name, message: tt('„%s“ möchte zusätzliche Berechtigungen').replace('%s', extension.name), detail: list
      });
      return r.response === 0;
    }
  });
  o.uiSession && ElectronChromeExtensions.handleCRXProtocol(o.uiSession);
  setupLifecycle(); // nach electron-chrome-extensions, damit chrome.contextMenus schon da ist
  extApis.init({ session: ses, openTab: (url) => send('tab:open', { url, active: true }) });

  ses.extensions.on('extension-loaded', (_e, ext) => { send('ext:changed'); startWorker(ext); });
  ses.extensions.on('extension-unloaded', (_e, x) => { send('ext:changed'); if (x && x.id) { try { extApis.contexts(x.id).length && extApis.call(x.id, 'offscreen', 'closeDocument'); } catch (_) { /* egal */ } } });

  migrateOldLayout();

  await cws.installChromeWebStore({
    session: ses,
    extensionsPath: dir,
    loadExtensions: false, // Lumen lädt selbst (ausgeschaltete bleiben aus)
    autoUpdate: true,
    minimumManifestVersion: 2,
    beforeInstall: async (d) => {
      const w = getWin();
      const perms = [].concat((d.manifest && d.manifest.permissions) || [], (d.manifest && d.manifest.host_permissions) || []);
      const r = await dialog.showMessageBox(w, {
        type: 'question', buttons: [tt('Hinzufügen'), tt('Abbrechen')], defaultId: 0, cancelId: 1,
        title: tt('Erweiterung hinzufügen'),
        message: tt('„%s“ zu Lumen hinzufügen?').replace('%s', d.localizedName || d.id),
        detail: perms.length ? tt('Berechtigungen:') + ' ' + perms.join(', ') : '',
        icon: d.icon
      });
      if (r.response === 0) setDisabled(d.id, false);
      return { action: r.response === 0 ? 'allow' : 'deny' };
    }
  });

  // Alle gleichzeitig laden statt nacheinander (schnellerer Start)
  const jobs = [];
  for (const [id, p] of Object.entries(discoverStore())) {
    if (isDisabled(id)) continue;
    jobs.push(loadPath(p).catch((err) => console.error('[ext] load', id, err && err.message)));
  }
  for (const e of Object.values(data().extensions)) {
    if (e.source !== 'unpacked' || e.enabled === false) continue;
    if (!fs.existsSync(path.join(e.path || '', 'manifest.json'))) { e.error = 'Ordner nicht gefunden'; continue; }
    jobs.push(loadPath(e.path).then((x) => { e.id = x.id; e.error = null; }, (err) => { e.error = String(err && err.message || err); }));
  }
  await Promise.all(jobs);
  store.save();
}

// ---------- Tabs (Verbindung zur Oberfläche) ----------
function bindUi(callbacks) { ui = callbacks; }

function addTab(wc, win) {
  if (!crx || wc.session !== ses) return;
  try { crx.addTab(wc, win); } catch (err) { console.error('[ext] addTab', err); }
}
let lastTabId = null;
function selectTab(wcId) {
  lastTabId = wcId;
  const wc = WC.fromId(wcId);
  if (crx && wc && !wc.isDestroyed() && wc.session === ses) { try { crx.selectTab(wc); } catch (_) { /* egal */ } }
}

const sameUrl = (a, b) => { try { return new URL(a).href === new URL(b).href; } catch (_) { return a === b; } };
function createTab(details) {
  return new Promise((resolve, reject) => {
    const req = ++reqSeq;
    const url = details.url || 'about:blank';
    // Zweiter Weg zur Oberfläche: den neuen Webseiten-Tab direkt an seiner ersten Navigation erkennen
    const onCreated = (_e, wc) => {
      if (wc.getType() !== 'webview' || wc.session !== ses) return;
      wc.once('did-start-navigation', (d) => { const u = (d && d.url) || wc.getURL(); if (sameUrl(u, url)) tabReady(req, wc.id); });
    };
    app.on('web-contents-created', onCreated);
    const timer = setTimeout(() => { app.off('web-contents-created', onCreated); pendingTabs.delete(req); reject(new Error('Tab konnte nicht erstellt werden')); }, 15000);
    pendingTabs.set(req, (wcId) => {
      clearTimeout(timer);
      app.off('web-contents-created', onCreated);
      pendingTabs.delete(req);
      const wc = WC.fromId(wcId);
      const w = getWin();
      if (!wc || !w) return reject(new Error('Tab nicht gefunden'));
      addTab(wc, w);
      resolve([wc, w]);
    });
    if (!ui) return reject(new Error('Oberfläche nicht bereit'));
    ui.create({ req, url, active: details.active !== false });
  });
}
function tabReady(req, wcId) { const fn = pendingTabs.get(req); if (fn) fn(wcId); }

function contextItems(wc, params) {
  if (!crx || wc.session !== ses) return [];
  try { return crx.getContextMenuItems(wc, params) || []; } catch (_) { return []; }
}

// ---------- Liste & Verwaltung ----------
function entry(p, extra) {
  let m = {};
  try { m = readManifest(p); } catch (_) { /* fehlt */ }
  return {
    name: localize(p, m, m.name) || extra.key,
    description: localize(p, m, m.description) || '',
    version: m.version || '',
    mv: m.manifest_version || null,
    icon: iconData(p, m),
    options: (m.options_ui && m.options_ui.page) || m.options_page || null,
    ...extra
  };
}

function list() {
  const loaded = new Map(api().getAllExtensions().map((x) => [x.id, x]));
  const out = [];
  for (const [id, p] of Object.entries(discoverStore())) {
    out.push(entry(p, { key: id, id: loaded.has(id) ? id : null, enabled: !isDisabled(id), source: 'store', storeId: id, error: null }));
  }
  for (const [key, e] of Object.entries(data().extensions)) {
    if (e.source !== 'unpacked') continue;
    out.push(entry(e.path, { key, id: e.id && loaded.has(e.id) ? e.id : null, enabled: e.enabled !== false, source: 'unpacked', error: e.error || null }));
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

async function installFromStore(input) {
  const m = /([a-p]{32})/.exec(String(input || ''));
  if (!m) throw new Error(tt('Keine gültige Erweiterungs-ID gefunden. Füge den Link aus dem Chrome Web Store ein.'));
  const id = m[1];
  setDisabled(id, false);
  const loadedBefore = api().getExtension(id);
  if (loadedBefore) return list().find((x) => x.key === id);
  const existing = discoverStore()[id];
  if (existing) await loadPath(existing);
  else {
    try {
      await cws.installExtension(id, { session: ses, extensionsPath: dir, loadExtensionOptions: { allowFileAccess: true } });
    } catch (err) {
      const cause = err && err.cause ? ` (${err.cause.code || err.cause.message || err.cause})` : '';
      throw new Error(String(err && err.message || err) + cause);
    }
  }
  return list().find((x) => x.key === id);
}

async function loadUnpacked(folder) {
  if (!folder || !fs.existsSync(path.join(folder, 'manifest.json'))) throw new Error(tt('Im gewählten Ordner liegt kein manifest.json.'));
  const key = 'local-' + crypto.createHash('sha1').update(folder).digest('hex').slice(0, 12);
  const old = data().extensions[key];
  if (old && old.id) { try { api().removeExtension(old.id); } catch (_) { /* egal */ } }
  const e = { path: folder, enabled: true, source: 'unpacked', installed: Date.now() };
  data().extensions[key] = e;
  try { const x = await loadPath(folder); e.id = x.id; e.error = null; } catch (err) { e.error = String(err && err.message || err); store.save(); throw err; }
  store.save();
  return list().find((x) => x.key === key);
}

async function toggle(key, on) {
  const un = data().extensions[key];
  if (un) {
    un.enabled = !!on;
    if (on) { try { const x = await loadPath(un.path); un.id = x.id; un.error = null; } catch (err) { un.error = String(err && err.message || err); } }
    else if (un.id) { try { api().removeExtension(un.id); } catch (_) { /* egal */ } }
    store.save();
    return list();
  }
  setDisabled(key, !on);
  if (on) {
    const p = discoverStore()[key];
    if (p && !api().getExtension(key)) await loadPath(p).catch((err) => console.error('[ext]', err));
  } else if (api().getExtension(key)) {
    api().removeExtension(key);
  }
  return list();
}

async function remove(key) {
  const un = data().extensions[key];
  if (un) {
    if (un.id) { try { api().removeExtension(un.id); } catch (_) { /* egal */ } }
    delete data().extensions[key];
  } else {
    await cws.uninstallExtension(key, { session: ses, extensionsPath: dir }).catch(() => {});
    delete data().extState[key];
    extApis.forget(key);
    fs.rmSync(path.join(dir, key), { recursive: true, force: true });
    setDisabled(key, false);
  }
  store.save();
  return list();
}

async function updateAll() {
  await cws.updateExtensions(ses);
  return list();
}

module.exports = { fetchStats: () => fetchViaBrowser, nodeFetch, init, bindUi, addTab, selectTab, tabReady, contextItems, list, installFromStore, loadUnpacked, toggle, remove, updateAll };
