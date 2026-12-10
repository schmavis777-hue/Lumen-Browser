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
      menus: (id, list) => ipcRenderer.send('lumen-ext:menus', id, list)
    });
    contextBridge.executeInMainWorld({
      func: function lumenExtensionLifecycle() {
        const bridge = globalThis.__lumenExt;
        try { delete globalThis.__lumenExt; } catch (_) { /* egal */ }
        if (!bridge || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return;
        const manifest = chrome.runtime.getManifest();
        const isWorker = typeof ServiceWorkerGlobalScope !== 'undefined' && self instanceof ServiceWorkerGlobalScope;
        if (!isWorker) {
          const bg = manifest.background || {};
          const p = location.pathname.replace(/^\//, '');
          if (p !== '_generated_background_page.html' && p !== bg.page) return; // nur die Hintergrundseite
        }
        const id = chrome.runtime.id;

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
