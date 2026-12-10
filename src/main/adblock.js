'use strict';
// Eingebauter Werbe- und Tracker-Blocker (Ghostery-Engine, kompatibel mit uBlock-/EasyList-Filtern).
// Grund: Werbeblocker-Erweiterungen für Manifest V3 (uBlock Origin Lite, AdGuard, ABP) brauchen
// chrome.declarativeNetRequest – das gibt es in Electron nicht. Dieser Blocker sitzt direkt im Netzwerk
// des Browsers, blendet Werbeflächen aus (kosmetische Filter) und lässt sich pro Website ausschalten.
const fs = require('fs');
const path = require('path');
const { ipcMain, net } = require('electron');
const store = require('./store');
const hub = require('./webrequest');

let ElectronBlocker = null;
let PRELOAD = null;
try {
  ({ ElectronBlocker } = require('@ghostery/adblocker-electron'));
  PRELOAD = require.resolve('@ghostery/adblocker-electron-preload');
} catch (err) { console.error('[adblock] Modul fehlt – npm install ausführen', err && err.message); }

let engine = null;
let ses = null;
let send = () => {};
let preloadId = null;
let attached = false;
let status = 'off'; // off | loading | ready | error
let lastError = null;
const counts = new Map(); // webContents-ID → blockierte Anfragen seit dem letzten Seitenaufruf
let total = 0;
let cosmeticCalls = 0;
const dirty = new Set();
let flushTimer = null;

const MAX_AGE = 4 * 864e5; // Filterlisten alle 4 Tage erneuern

function cfg() {
  if (!store.data.adblock || typeof store.data.adblock !== 'object') store.data.adblock = { enabled: true, allow: [] };
  if (!Array.isArray(store.data.adblock.allow)) store.data.adblock.allow = [];
  return store.data.adblock;
}

function hostOf(u) { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.hostname.replace(/^www\./, '') : null; } catch (_) { return null; } }
function isAllowed(url) {
  const h = hostOf(url);
  if (!h) return true; // chrome-extension://, file:// usw. nie anfassen
  return cfg().allow.some((a) => h === a || h.endsWith('.' + a));
}
function topUrl(details) {
  try { if (details.webContents && !details.webContents.isDestroyed()) return details.webContents.getURL() || details.url; } catch (_) { /* weg */ }
  return details.referrer || details.url;
}

function bump(wcId) {
  if (typeof wcId !== 'number') return;
  counts.set(wcId, (counts.get(wcId) || 0) + 1);
  total++;
  dirty.add(wcId);
  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      for (const id of dirty) send('adblock:count', { wcId: id, n: counts.get(id) || 0 });
      dirty.clear();
    }, 400);
  }
}

function onBeforeRequest(details, cb) {
  if (!engine || !cfg().enabled) return cb({});
  if (details.resourceType === 'mainFrame') {
    if (typeof details.webContentsId === 'number') { counts.set(details.webContentsId, 0); send('adblock:count', { wcId: details.webContentsId, n: 0 }); }
    return cb({});
  }
  const top = details.resourceType === 'mainFrame' ? details.url : topUrl(details);
  if (isAllowed(top)) return cb({});
  try {
    engine.onBeforeRequest(details, (r) => {
      if (r && (r.cancel || r.redirectURL)) bump(details.webContentsId);
      cb(r || {});
    });
  } catch (_) { cb({}); }
}

function onHeadersReceived(details, cb) {
  if (!engine || !cfg().enabled || isAllowed(details.resourceType === 'mainFrame' ? details.url : topUrl(details))) return cb({});
  try { engine.onHeadersReceived(details, cb); } catch (_) { cb({}); }
}

// Netzwerk-Filter hängen dauerhaft an der zentralen Stelle (webrequest.js) und prüfen selbst, ob sie aktiv sind
function attach() {
  if (attached || !ses || !engine) return;
  if (PRELOAD) {
    try { preloadId = ses.registerPreloadScript({ type: 'frame', filePath: PRELOAD }); } catch (err) { console.error('[adblock] preload', err); }
  }
  attached = true;
}
function detach() {
  if (!attached || !ses) return;
  if (preloadId) { try { ses.unregisterPreloadScript(preloadId); } catch (_) { /* egal */ } preloadId = null; }
  attached = false;
}

async function buildEngine(cacheFile) {
  let stat = null;
  try { stat = fs.statSync(cacheFile); } catch (_) { /* kein Cache */ }
  if (stat && Date.now() - stat.mtimeMs < MAX_AGE) {
    try { return ElectronBlocker.deserialize(fs.readFileSync(cacheFile)); } catch (_) { /* neu laden */ }
  }
  try {
    const e = await ElectronBlocker.fromPrebuiltAdsAndTracking((url, init) => net.fetch(url, init));
    try { fs.writeFileSync(cacheFile, Buffer.from(e.serialize())); } catch (_) { /* egal */ }
    return e;
  } catch (err) {
    if (stat) return ElectronBlocker.deserialize(fs.readFileSync(cacheFile)); // veralteter Cache ist besser als nichts
    throw err;
  }
}

async function init(o) {
  ses = o.session;
  send = o.send;
  cfg();
  hub.addHandler('onBeforeRequest', onBeforeRequest);
  hub.addHandler('onHeadersReceived', onHeadersReceived);
  // Kosmetische Filter (Werbeflächen ausblenden) – nur wenn erlaubt
  ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (event, url, msg) => {
    cosmeticCalls++;
    if (!engine || !cfg().enabled || event.sender.session !== ses) return undefined;
    let page = url;
    try { page = event.sender.getURL() || url; } catch (_) { /* egal */ }
    if (isAllowed(page)) return undefined;
    return engine.onInjectCosmeticFilters(event, url, msg);
  });
  ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', (event) => (engine ? engine.onIsMutationObserverEnabled(event) : false));

  if (!ElectronBlocker) { status = 'error'; lastError = 'Modul fehlt'; return; }
  status = 'loading';
  try {
    engine = await buildEngine(path.join(o.userData, 'adblock-engine.bin'));
    status = 'ready';
    if (cfg().enabled) attach();
  } catch (err) {
    status = 'error';
    lastError = String(err && err.message || err);
    console.error('[adblock]', err);
  }
  send('adblock:changed');
}

function state(url) {
  const h = hostOf(url || '');
  return {
    enabled: !!cfg().enabled, status, error: lastError, total, cosmeticCalls,
    host: h, allowed: h ? isAllowed(url) : false, allowList: cfg().allow.slice()
  };
}
function count(wcId) { return counts.get(wcId) || 0; }

function setEnabled(on) {
  cfg().enabled = !!on;
  store.save();
  if (on) attach(); else detach();
  send('adblock:changed');
  return state();
}
function setAllowed(host, allow) {
  const h = String(host || '').replace(/^www\./, '').toLowerCase();
  if (!h) return state();
  const c = cfg();
  c.allow = c.allow.filter((x) => x !== h);
  if (allow) c.allow.push(h);
  store.save();
  send('adblock:changed');
  return state('https://' + h + '/');
}

module.exports = { init, state, count, setEnabled, setAllowed };
