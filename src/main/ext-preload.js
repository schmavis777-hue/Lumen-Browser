'use strict';
// Läuft im Hintergrund von Erweiterungen (MV3-Service-Worker und MV2-Hintergrundseite).
// Electron löst chrome.runtime.onInstalled und onStartup nie aus – genau dort legen die meisten
// Erweiterungen ihre Kontextmenü-Einträge an. Chrome merkt sich diese Einträge zudem über Neustarts.
// Dieses Skript holt beides nach: onInstalled (install/update) bzw. onStartup zum richtigen Zeitpunkt
// und stellt gemerkte Kontextmenü-Einträge nach einem Neustart von Lumen wieder her.
const { contextBridge, ipcRenderer } = require('electron');

const inFrame = process.type !== 'service-worker';
const relevant = !inFrame || (typeof location !== 'undefined' && location.protocol === 'chrome-extension:');

if (relevant && typeof contextBridge.executeInMainWorld === 'function') {
  try {
    contextBridge.exposeInMainWorld('__lumenExt', {
      start: (id, version) => ipcRenderer.invoke('lumen-ext:start', id, version),
      menus: (id, list) => ipcRenderer.send('lumen-ext:menus', id, list),
      dl: (id, op, arg) => ipcRenderer.invoke('lumen-ext:dl', id, op, arg),
      wrSub: (id, events) => ipcRenderer.send('lumen-ext:wr-sub', id, events),
      api: (id, ns, op, arg) => ipcRenderer.invoke('lumen-ext:api', id, ns, op, arg),
      onWr: (cb) => { ipcRenderer.on('lumen-ext:wr', (_e, ev, d) => { try { cb(ev, d); } catch (_) { /* egal */ } }); }
    });
    contextBridge.executeInMainWorld({
      func: function lumenExtensionLifecycle() {
        const bridge = globalThis.__lumenExt;
        try { delete globalThis.__lumenExt; } catch (_) { /* egal */ }
        if (!bridge || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return;
        const manifest = chrome.runtime.getManifest();
        const isWorker = typeof ServiceWorkerGlobalScope !== 'undefined' && self instanceof ServiceWorkerGlobalScope;
        const id = chrome.runtime.id;
        const perms0 = [].concat(manifest.permissions || []);

        // ---------- Fehlende Namensräume: offscreen, declarativeNetRequest, sidePanel ----------
        // electron-chrome-extensions friert "chrome" ein – darum eine erweiterte Kopie davon setzen.
        const promiseOrCb = (fn) => function (...a) {
          const cb = typeof a[a.length - 1] === 'function' ? a.pop() : null;
          const p = fn(...a);
          if (cb) { p.then((r) => cb(r), (e) => { console.error(e); cb(undefined); }); return undefined; }
          return p;
        };
        const api = (ns, op) => promiseOrCb((arg) => bridge.api(id, ns, op, arg === undefined ? null : arg));
        const extra = {};
        if (perms0.includes('offscreen') && !chrome.offscreen) {
          extra.offscreen = {
            createDocument: api('offscreen', 'createDocument'), closeDocument: api('offscreen', 'closeDocument'), hasDocument: api('offscreen', 'hasDocument'),
            Reason: { TESTING: 'TESTING', AUDIO_PLAYBACK: 'AUDIO_PLAYBACK', IFRAME_SCRIPTING: 'IFRAME_SCRIPTING', DOM_SCRAPING: 'DOM_SCRAPING', BLOBS: 'BLOBS', DOM_PARSER: 'DOM_PARSER', USER_MEDIA: 'USER_MEDIA', DISPLAY_MEDIA: 'DISPLAY_MEDIA', WEB_RTC: 'WEB_RTC', CLIPBOARD: 'CLIPBOARD', LOCAL_STORAGE: 'LOCAL_STORAGE', WORKERS: 'WORKERS', BATTERY_STATUS: 'BATTERY_STATUS', MATCH_MEDIA: 'MATCH_MEDIA', GEOLOCATION: 'GEOLOCATION' }
          };
        }
        // Auch wenn Electron eine eigene declarativeNetRequest-Schnittstelle mitbringt: die speichert Regeln nur,
        // wendet sie aber nicht an. Darum immer die von Lumen.
        if (perms0.some((p) => /^declarativeNetRequest/.test(p))) {
          const ops = ['updateSessionRules', 'getSessionRules', 'updateDynamicRules', 'getDynamicRules', 'getAvailableStaticRuleCount', 'getEnabledRulesets', 'updateEnabledRulesets', 'updateStaticRules', 'isRegexSupported', 'getMatchedRules', 'setExtensionActionOptions', 'testMatchOutcome'];
          const dnr = {};
          ops.forEach((op) => { dnr[op] = api('dnr', op); });
          const evt = () => ({ addListener() {}, removeListener() {}, hasListener() { return false; }, hasListeners() { return false; } });
          Object.assign(dnr, {
            onRuleMatchedDebug: evt(),
            MAX_NUMBER_OF_SESSION_RULES: 5000, MAX_NUMBER_OF_DYNAMIC_RULES: 30000, MAX_NUMBER_OF_DYNAMIC_AND_SESSION_RULES: 5000, MAX_NUMBER_OF_UNSAFE_SESSION_RULES: 5000,
            MAX_NUMBER_OF_UNSAFE_DYNAMIC_RULES: 5000, MAX_NUMBER_OF_REGEX_RULES: 1000, MAX_NUMBER_OF_STATIC_RULESETS: 100, MAX_NUMBER_OF_ENABLED_STATIC_RULESETS: 50,
            GUARANTEED_MINIMUM_STATIC_RULES: 30000, GETMATCHEDRULES_QUOTA_INTERVAL: 10, MAX_GETMATCHEDRULES_CALLS_PER_INTERVAL: 20, DYNAMIC_RULESET_ID: '_dynamic', SESSION_RULESET_ID: '_session',
            RuleActionType: { BLOCK: 'block', REDIRECT: 'redirect', ALLOW: 'allow', UPGRADE_SCHEME: 'upgradeScheme', MODIFY_HEADERS: 'modifyHeaders', ALLOW_ALL_REQUESTS: 'allowAllRequests' },
            HeaderOperation: { APPEND: 'append', SET: 'set', REMOVE: 'remove' },
            ResourceType: { MAIN_FRAME: 'main_frame', SUB_FRAME: 'sub_frame', STYLESHEET: 'stylesheet', SCRIPT: 'script', IMAGE: 'image', FONT: 'font', OBJECT: 'object', XMLHTTPREQUEST: 'xmlhttprequest', PING: 'ping', CSP_REPORT: 'csp_report', MEDIA: 'media', WEBSOCKET: 'websocket', WEBTRANSPORT: 'webtransport', WEBBUNDLE: 'webbundle', OTHER: 'other' },
            RequestMethod: { CONNECT: 'connect', DELETE: 'delete', GET: 'get', HEAD: 'head', OPTIONS: 'options', PATCH: 'patch', POST: 'post', PUT: 'put', OTHER: 'other' },
            DomainType: { FIRST_PARTY: 'firstParty', THIRD_PARTY: 'thirdParty' }
          });
          extra.declarativeNetRequest = dnr;
        }
        if (perms0.includes('sidePanel') && !chrome.sidePanel) {
          extra.sidePanel = { setOptions: api('sidePanel', 'setOptions'), getOptions: api('sidePanel', 'getOptions'), setPanelBehavior: api('sidePanel', 'setPanelBehavior'), getPanelBehavior: api('sidePanel', 'getPanelBehavior'), open: api('sidePanel', 'open') };
        }
        if (Object.keys(extra).length) {
          const nc = Object.create(Object.getPrototypeOf(chrome));
          const desc = Object.getOwnPropertyDescriptors(chrome);
          for (const k of Object.keys(desc)) desc[k] = { value: chrome[k], writable: true, configurable: true, enumerable: true };
          Object.defineProperties(nc, desc);
          Object.assign(nc, extra);
          try { Object.defineProperty(globalThis, 'chrome', { value: nc, configurable: true, writable: true, enumerable: false }); } catch (_) { /* nicht ersetzbar */ }
        }
        // runtime.getContexts (für Offscreen-Dokumente)
        if (chrome.runtime && typeof chrome.runtime.getContexts !== 'function') {
          try { Object.defineProperty(chrome.runtime, 'getContexts', { value: promiseOrCb((f) => bridge.api(id, 'offscreen', 'getContexts', f || null)), configurable: true, writable: true }); } catch (_) { /* gesperrt */ }
        }

        // Neuere Chromium-Versionen haben zusätzlich den Namensraum "browser" (wie Firefox). Er ist ein eigenes
        // Objekt ohne die Ergänzungen von Lumen (windows, contextMenus, cookies …). Erweiterungen mit
        // webextension-polyfill (z. B. Video DownloadHelper) nehmen "browser", wenn es existiert → auf chrome umleiten.
        const B = globalThis.browser;
        let browserNs = null;
        if (B && B !== chrome) {
          try { Object.defineProperty(globalThis, 'browser', { value: chrome, configurable: true, writable: true, enumerable: false }); } catch (_) { /* weiter unten */ }
          if (globalThis.browser !== chrome) {
            browserNs = B;
            for (const k of Object.keys(chrome)) {
              if (B[k] === chrome[k]) continue;
              try { Object.defineProperty(B, k, { value: chrome[k], configurable: true, writable: true, enumerable: true }); } catch (_) { try { B[k] = chrome[k]; } catch (__) { /* gesperrt */ } }
            }
          }
        }

        // ---------- chrome.downloads (in electron-chrome-extensions nur leere Platzhalter) ----------
        const perms = [].concat(manifest.permissions || []);
        if (perms.includes('downloads') && chrome.downloads) {
          const D = chrome.downloads;
          const mkEvent = () => {
            const ls = new Set();
            return { addListener: (f) => { ls.add(f); kick(); }, removeListener: (f) => ls.delete(f), hasListener: (f) => ls.has(f), hasListeners: () => ls.size > 0, _emit: (...a) => ls.forEach((f) => { try { f(...a); } catch (e) { console.error(e); } }) };
          };
          const ev = { onCreated: mkEvent(), onChanged: mkEvent(), onErased: mkEvent(), onDeterminingFilename: mkEvent() };
          const known = new Map(); // id → letzter Stand
          let timer = null;
          const diff = (a, b) => {
            const d = { id: b.id };
            let changed = false;
            for (const k of ['state', 'paused', 'error', 'filename', 'totalBytes', 'fileSize', 'exists', 'canResume', 'endTime', 'url', 'finalUrl', 'mime']) {
              if (a[k] !== b[k] && b[k] !== undefined) { d[k] = { current: b[k] }; if (a[k] !== undefined) d[k].previous = a[k]; changed = true; }
            }
            return changed ? d : null;
          };
          const poll = async () => {
            timer = null;
            if (!known.size) return;
            let list = [];
            try { list = await bridge.dl(id, 'search', { idList: [...known.keys()] }); } catch (_) { return; }
            for (const it of list) {
              const prev = known.get(it.id) || {};
              const d = diff(prev, it);
              known.set(it.id, it);
              if (d) ev.onChanged._emit(d);
            }
            if (list.some((it) => it.state === 'in_progress')) timer = setTimeout(poll, 700);
          };
          function kick() { if (!timer && known.size) timer = setTimeout(poll, 300); }
          const call = (op, mapArg) => function (...a) {
            const cb = typeof a[a.length - 1] === 'function' ? a.pop() : null;
            const p = bridge.dl(id, op, mapArg ? mapArg(...a) : a[0]).then(async (r) => {
              if (op === 'download' && typeof r === 'number') {
                const [it] = await bridge.dl(id, 'search', { id: r });
                if (it) { known.set(r, it); ev.onCreated._emit(it); kick(); }
              }
              if (op === 'erase' && Array.isArray(r)) r.forEach((x) => { known.delete(x); ev.onErased._emit(x); });
              if (['pause', 'resume', 'cancel'].includes(op)) kick();
              return r;
            });
            if (cb) { p.then((r) => cb(r), (e) => { try { chrome.runtime.lastError = { message: String(e && e.message || e) }; } catch (_) { /* egal */ } cb(undefined); }); return undefined; }
            return p;
          };
          const impl = {
            download: call('download'), search: call('search'), pause: call('pause'), resume: call('resume'), cancel: call('cancel'),
            erase: call('erase'), open: call('open'), show: call('show'), showDefaultFolder: call('showDefaultFolder'), removeFile: call('removeFile'),
            getFileIcon: call('getFileIcon'), acceptDanger: call('acceptDanger'), setShelfEnabled: () => {}, setUiOptions: () => Promise.resolve(),
            ...ev
          };
          for (const k of Object.keys(impl)) {
            try { Object.defineProperty(D, k, { value: impl[k], configurable: true, writable: true, enumerable: true }); } catch (_) { try { D[k] = impl[k]; } catch (__) { /* gesperrt */ } }
          }
        }

        // ---------- chrome.webRequest: Ereignisse kommen von Lumen (siehe extensions.js) ----------
        if (perms.includes('webRequest') && chrome.webRequest) {
          const WR = chrome.webRequest;
          const names = ['onBeforeRequest', 'onBeforeSendHeaders', 'onSendHeaders', 'onHeadersReceived', 'onAuthRequired', 'onResponseStarted', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred'];
          const subs = {};
          let pending = false;
          const announce = () => {
            if (pending) return;
            pending = true;
            Promise.resolve().then(() => {
              pending = false;
              const out = {};
              for (const n of names) {
                if (!subs[n].length) continue;
                out[n] = subs[n].map((l) => ({ urls: Array.isArray(l.filter.urls) ? l.filter.urls.map(String) : undefined, types: Array.isArray(l.filter.types) ? l.filter.types.map(String) : undefined, tabId: typeof l.filter.tabId === 'number' ? l.filter.tabId : undefined }));
              }
              bridge.wrSub(id, out);
            });
          };
          const esc = (x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
          const reCache = new Map();
          const patRe = (p) => {
            if (reCache.has(p)) return reCache.get(p);
            let re = null;
            if (p === '<all_urls>') re = /^(https?|wss?|ftp|file|data):/;
            else {
              const m = /^(\*|https?|wss?|ftp|file|urn):\/\/([^/]*)(\/.*)?$/.exec(p);
              if (m) {
                const sch = m[1] === '*' ? '(https?|wss?)' : m[1];
                let host = m[2];
                let h;
                if (host === '*' || host === '') h = '[^/]*';
                else if (host.startsWith('*.')) h = '([^/]*\\.)?' + esc(host.slice(2)) + '(:\\d+)?';
                else h = esc(host) + (host.includes(':') ? '' : '(:\\d+)?');
                const path = (m[3] || '/*').split('*').map(esc).join('.*');
                re = new RegExp('^' + sch + '://' + h + path + '$');
              }
            }
            reCache.set(p, re);
            return re;
          };
          const matches = (f, d) => {
            if (!f) return true;
            if (Array.isArray(f.types) && f.types.length && !f.types.includes(d.type)) return false;
            if (typeof f.tabId === 'number' && f.tabId !== d.tabId) return false;
            if (Array.isArray(f.urls) && f.urls.length) return f.urls.some((p) => { const re = patRe(p); return re && re.test(d.url); });
            return true;
          };
          for (const n of names) {
            const list = (subs[n] = []);
            const evObj = {
              addListener(fn, filter, spec) { if (typeof fn !== 'function') return; list.push({ fn, filter: filter || {}, spec: [].concat(spec || []) }); announce(); },
              removeListener(fn) { const i = list.findIndex((l) => l.fn === fn); if (i >= 0) { list.splice(i, 1); announce(); } },
              hasListener(fn) { return list.some((l) => l.fn === fn); },
              hasListeners() { return list.length > 0; }
            };
            try { Object.defineProperty(WR, n, { value: evObj, configurable: true, writable: true, enumerable: true }); } catch (_) { try { WR[n] = evObj; } catch (__) { /* gesperrt */ } }
          }
          bridge.onWr((ev, d) => {
            const list = subs[ev];
            if (!list || !list.length) return;
            for (const l of list.slice()) {
              if (!matches(l.filter, d)) continue;
              const x = Object.assign({}, d);
              if (!l.spec.includes('responseHeaders')) delete x.responseHeaders;
              if (!l.spec.includes('requestHeaders')) delete x.requestHeaders;
              try { l.fn(x); } catch (e) { console.error(e); }
            }
          });
        }

        if (!isWorker) {
          const bg = manifest.background || {};
          const p = location.pathname.replace(/^\//, '');
          if (p !== '_generated_background_page.html' && p !== bg.page) return; // Rest nur für die Hintergrundseite
        }

        // Kontextmenü-Einträge mitschreiben, damit Lumen sie nach einem Neustart wiederherstellen kann
        const cm = chrome.contextMenus;
        let mirror = [];
        let orig = null;
        const plain = (p) => { const o = {}; for (const k in p) if (typeof p[k] !== 'function') o[k] = p[k]; return o; };
        const sync = () => { try { bridge.menus(id, JSON.parse(JSON.stringify(mirror))); } catch (_) { /* egal */ } };
        if (cm && typeof cm.create === 'function') {
          orig = { create: cm.create, update: cm.update, remove: cm.remove, removeAll: cm.removeAll };
          try {
            cm.create = function (props, cb) {
              const r = orig.create.call(cm, props, cb);
              const c = plain(props || {});
              if (c.id === undefined) c.id = r;
              mirror = mirror.filter((x) => x.id !== c.id).concat(c);
              sync();
              return r;
            };
            if (orig.update) {
              cm.update = function (mid, props, cb) {
                const r = orig.update.call(cm, mid, props, cb);
                mirror = mirror.map((x) => (x.id === mid ? Object.assign({}, x, plain(props || {})) : x));
                sync();
                return r;
              };
            }
            cm.remove = function (mid, cb) {
              const r = orig.remove.call(cm, mid, cb);
              mirror = mirror.filter((x) => x.id !== mid && x.parentId !== mid);
              sync();
              return r;
            };
            cm.removeAll = function (cb) {
              const r = orig.removeAll.call(cm, cb);
              mirror = [];
              sync();
              return r;
            };
          } catch (_) { orig = null; }
        }

        // Listener für onInstalled / onStartup einsammeln
        const installed = [];
        const startup = [];
        const collect = (ev, list) => {
          if (!ev || typeof ev.addListener !== 'function') return;
          const add = ev.addListener.bind(ev);
          const rem = ev.removeListener && ev.removeListener.bind(ev);
          try {
            ev.addListener = function (fn) { list.push(fn); return add(fn); };
            if (rem) ev.removeListener = function (fn) { const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); return rem(fn); };
          } catch (_) { /* nicht veränderbar */ }
        };
        collect(chrome.runtime.onInstalled, installed);
        collect(chrome.runtime.onStartup, startup);
        if (browserNs && browserNs.runtime && browserNs.runtime !== chrome.runtime) {
          collect(browserNs.runtime.onInstalled, installed);
          collect(browserNs.runtime.onStartup, startup);
        }

        bridge.start(id, manifest.version).then((r) => {
          if (!r) return;
          // erst nachdem das Hintergrund-Skript seine Listener registriert hat
          setTimeout(() => {
            if (r.reason) {
              if (orig) { try { orig.removeAll.call(cm, () => void chrome.runtime.lastError); } catch (_) { /* egal */ } mirror = []; sync(); }
              const details = { reason: r.reason };
              if (r.previousVersion) details.previousVersion = r.previousVersion;
              installed.forEach((fn) => { try { fn(details); } catch (e) { console.error(e); } });
            } else {
              if (orig && Array.isArray(r.menus) && r.menus.length) {
                mirror = r.menus.slice();
                r.menus.forEach((p) => { try { orig.create.call(cm, Object.assign({}, p), () => void chrome.runtime.lastError); } catch (_) { /* egal */ } });
              }
              if (r.startup) startup.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
            }
          }, 0);
        }).catch(() => {});
      }
    });
  } catch (e) {
    console.error('[lumen-ext]', e);
  }
}
