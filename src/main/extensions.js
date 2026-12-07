'use strict';
// Chrome-Erweiterungen: Installation aus dem Chrome Web Store (CRX), entpackt laden, Popups öffnen
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { BrowserWindow } = require('electron');
const AdmZip = require('adm-zip');
const store = require('./store');

let sessions = [];
let mainSes = null;
let dir = null;
let popupWin = null;

const api = (s) => s.extensions || s; // Electron >= 35: session.extensions, älter: session.*

function stripBom(s) { return s.replace(/^﻿/, ''); }

function readManifest(p) {
  return JSON.parse(stripBom(fs.readFileSync(path.join(p, 'manifest.json'), 'utf8')));
}

function localize(p, m, s) {
  if (typeof s !== 'string') return s || '';
  const mm = /^__MSG_(.+)__$/.exec(s);
  if (!mm) return s;
  const locales = ['de', 'de_CH', m.default_locale, 'en', 'en_US'].filter(Boolean);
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

async function loadEntry(key) {
  const e = store.data.extensions[key];
  if (!e) throw new Error('Unbekannte Erweiterung');
  e.error = null;
  let id = null;
  for (const s of sessions) {
    try {
      const ext = await api(s).loadExtension(e.path, { allowFileAccess: true });
      if (s === mainSes) id = ext.id;
    } catch (err) {
      if (s === mainSes) { e.error = String(err && err.message || err); throw err; }
    }
  }
  e.id = id;
  store.save();
  return id;
}

function unloadEntry(key) {
  const e = store.data.extensions[key];
  if (!e || !e.id) return;
  for (const s of sessions) { try { api(s).removeExtension(e.id); } catch (_) { /* egal */ } }
}

async function init(sesList, userData) {
  sessions = sesList;
  mainSes = sesList[0];
  dir = path.join(userData, 'extensions');
  fs.mkdirSync(dir, { recursive: true });
  for (const [key, e] of Object.entries(store.data.extensions)) {
    if (!fs.existsSync(path.join(e.path || '', 'manifest.json'))) { e.error = 'Ordner nicht gefunden'; continue; }
    if (e.enabled) await loadEntry(key).catch(() => {});
  }
}

function list() {
  return Object.entries(store.data.extensions).map(([key, e]) => {
    let m = {};
    try { m = readManifest(e.path); } catch (_) { /* fehlt */ }
    const action = m.action || m.browser_action || m.page_action || {};
    return {
      key,
      id: e.id || null,
      enabled: !!e.enabled,
      source: e.source,
      storeId: e.storeId || null,
      error: e.error || null,
      name: localize(e.path, m, m.name) || key,
      description: localize(e.path, m, m.description) || '',
      version: m.version || '',
      mv: m.manifest_version || null,
      icon: iconData(e.path, m),
      popup: action.default_popup || null,
      title: localize(e.path, m, action.default_title) || null,
      options: (m.options_ui && m.options_ui.page) || m.options_page || null
    };
  });
}

// ---------- CRX lesen ----------
function readVarint(b, o) {
  let r = 0, s = 0, x;
  do { x = b[o++]; r += (x & 0x7f) * Math.pow(2, s); s += 7; } while (x & 0x80 && o < b.length);
  return [r, o];
}
function protoFields(b) {
  const out = [];
  let o = 0;
  while (o < b.length) {
    let tag; [tag, o] = readVarint(b, o);
    const f = Math.floor(tag / 8), wt = tag & 7;
    if (wt === 2) { let l; [l, o] = readVarint(b, o); out.push([f, b.subarray(o, o + l)]); o += l; }
    else if (wt === 0) { [, o] = readVarint(b, o); }
    else if (wt === 5) o += 4;
    else if (wt === 1) o += 8;
    else break;
  }
  return out;
}
function idFromKey(k) {
  return crypto.createHash('sha256').update(k).digest('hex').slice(0, 32)
    .split('').map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}
function parseCrx(buf, expectedId) {
  if (buf.toString('ascii', 0, 4) !== 'Cr24') {
    if (buf.readUInt32LE(0) === 0x04034b50) return { zip: buf, publicKey: null };
    throw new Error('Unbekanntes Paketformat – ist die Erweiterung noch im Store verfügbar?');
  }
  const ver = buf.readUInt32LE(4);
  if (ver === 2) {
    const kl = buf.readUInt32LE(8), sl = buf.readUInt32LE(12);
    return { publicKey: buf.subarray(16, 16 + kl), zip: buf.subarray(16 + kl + sl) };
  }
  if (ver === 3) {
    const hl = buf.readUInt32LE(8);
    const header = buf.subarray(12, 12 + hl);
    let publicKey = null;
    try {
      const keys = protoFields(header).filter(([f]) => f === 2)
        .map(([, v]) => (protoFields(v).find(([f]) => f === 1) || [])[1]).filter(Boolean);
      publicKey = keys.find((k) => idFromKey(k) === expectedId) || null;
    } catch (_) { publicKey = null; }
    return { publicKey, zip: buf.subarray(12 + hl) };
  }
  throw new Error('CRX-Version ' + ver + ' wird nicht unterstützt');
}

async function installFromStore(input) {
  const m = /([a-p]{32})/.exec(String(input || ''));
  if (!m) throw new Error('Keine gültige Erweiterungs-ID gefunden. Füge den Link aus dem Chrome Web Store ein.');
  const id = m[1];
  const url = 'https://clients2.google.com/service/update2/crx?response=redirect' +
    `&prodversion=${process.versions.chrome}&acceptformat=crx2,crx3` +
    `&x=id%3D${id}%26installsource%3Dondemand%26uc`;
  const r = await mainSes.fetch(url);
  if (!r.ok) throw new Error('Download fehlgeschlagen (HTTP ' + r.status + ')');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 64) throw new Error('Leere Antwort – die Erweiterung ist evtl. nicht (mehr) im Store verfügbar.');
  const { zip, publicKey } = parseCrx(buf, id);

  const key = 'store-' + id;
  const target = path.join(dir, id);
  if (store.data.extensions[key]) unloadEntry(key);
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  new AdmZip(zip).extractAllTo(target, true);
  // Chrome-interne Signaturdaten – beim Laden als entpackte Erweiterung nicht erlaubt
  fs.rmSync(path.join(target, '_metadata'), { recursive: true, force: true });

  let man;
  try { man = readManifest(target); } catch (_) { throw new Error('Das Paket enthält kein gültiges manifest.json.'); }
  if (publicKey && !man.key) {
    // Gleiche ID wie im Chrome Web Store behalten
    man.key = publicKey.toString('base64');
    fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(man, null, 2));
  }
  store.data.extensions[key] = { path: target, enabled: true, source: 'store', storeId: id, installed: Date.now() };
  store.save();
  await loadEntry(key);
  return list().find((x) => x.key === key);
}

async function loadUnpacked(folder) {
  if (!folder || !fs.existsSync(path.join(folder, 'manifest.json'))) throw new Error('Im gewählten Ordner liegt kein manifest.json.');
  const key = 'local-' + crypto.createHash('sha1').update(folder).digest('hex').slice(0, 12);
  if (store.data.extensions[key]) unloadEntry(key);
  store.data.extensions[key] = { path: folder, enabled: true, source: 'unpacked', installed: Date.now() };
  store.save();
  await loadEntry(key);
  return list().find((x) => x.key === key);
}

async function toggle(key, on) {
  const e = store.data.extensions[key];
  if (!e) return list();
  e.enabled = !!on;
  if (on) await loadEntry(key).catch(() => {}); else unloadEntry(key);
  store.save();
  return list();
}

function remove(key) {
  const e = store.data.extensions[key];
  if (!e) return list();
  unloadEntry(key);
  if (e.source === 'store' && e.path && e.path.startsWith(dir)) fs.rmSync(e.path, { recursive: true, force: true });
  delete store.data.extensions[key];
  store.save();
  return list();
}

function openPopup(key, parent, rect) {
  const e = store.data.extensions[key];
  const info = list().find((x) => x.key === key);
  if (!e || !e.id || !info || !info.popup) return false;
  if (popupWin && !popupWin.isDestroyed()) popupWin.close();
  const cb = parent.getContentBounds();
  const place = (w, h) => ({
    x: Math.round(Math.max(cb.x, cb.x + rect.right - w)),
    y: Math.round(cb.y + rect.bottom + 6),
    width: w, height: h
  });
  const w = new BrowserWindow({
    ...place(360, 480),
    parent, frame: false, resizable: false, show: false, skipTaskbar: true,
    backgroundColor: '#ffffff',
    webPreferences: { session: mainSes, contextIsolation: true, nodeIntegration: false }
  });
  popupWin = w;
  w.loadURL(`chrome-extension://${e.id}/${info.popup.replace(/^\//, '')}`).catch(() => {});
  w.webContents.once('did-finish-load', async () => {
    await new Promise((r) => setTimeout(r, 120));
    try {
      const [W, H] = await w.webContents.executeJavaScript(
        '[Math.ceil(document.documentElement.scrollWidth),Math.ceil(document.documentElement.scrollHeight)]');
      w.setBounds(place(Math.min(800, Math.max(220, W)), Math.min(600, Math.max(80, H))));
    } catch (_) { /* Standardgrösse */ }
    if (!w.isDestroyed()) w.show();
  });
  w.on('blur', () => { if (!w.isDestroyed()) w.close(); });
  return true;
}

module.exports = { init, list, installFromStore, loadUnpacked, toggle, remove, openPopup };
