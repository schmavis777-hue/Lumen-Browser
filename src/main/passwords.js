'use strict';
// Passwort-Manager: Anmeldungen erkennen, "Speichern / Nie / Nicht jetzt" anbieten, verschlüsselt speichern
// (safeStorage = Windows DPAPI bzw. macOS-Schlüsselbund) und beim nächsten Besuch zum Ausfüllen anbieten.
const { ipcMain, safeStorage, clipboard } = require('electron');
const crypto = require('crypto');
const store = require('./store');

let ctx = null; // { getWin, browseSes, send }
const pending = new Map(); // webContents-ID -> erkannte Anmeldung, wartet auf erfolgreiches Absenden
const offers = new Map();  // Angebots-ID -> Anmeldung, wartet auf Entscheidung in der Oberfläche

const S = () => store.data.settings || {};
const originOf = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.origin : null; } catch (_) { return null; } };
const canCrypt = () => { try { return safeStorage.isEncryptionAvailable(); } catch (_) { return false; } };
const enc = (s) => safeStorage.encryptString(s).toString('base64');
const dec = (b) => safeStorage.decryptString(Buffer.from(b, 'base64'));
const list = () => { if (!Array.isArray(store.data.passwords)) store.data.passwords = []; return store.data.passwords; };
const never = () => { if (!Array.isArray(store.data.pwNever)) store.data.pwNever = []; return store.data.pwNever; };
const isTab = (wc) => !!(wc && !wc.isDestroyed() && ctx && wc.session === ctx.browseSes);
const fromUI = (e) => { const w = ctx && ctx.getWin(); return !!(w && !w.isDestroyed() && e.sender === w.webContents); };

function offer(wcId) {
  const p = pending.get(wcId);
  if (!p) return;
  pending.delete(wcId);
  if (Date.now() - p.time > 20000) return;
  const existing = list().find((x) => x.origin === p.origin && x.username === p.username);
  if (existing) {
    let same = false;
    try { same = dec(existing.pw) === p.password; } catch (_) { same = false; }
    if (same) { existing.used = Date.now(); store.save(); return; }
  }
  const id = crypto.randomUUID();
  offers.set(id, { ...p, wcId });
  setTimeout(() => offers.delete(id), 10 * 60 * 1000);
  ctx.send('pw:offer', { id, wcId, origin: p.origin, username: p.username, length: Math.min(p.password.length, 24), update: !!existing });
}

// Erst anbieten, wenn die Anmeldung wirklich abgeschickt wurde (Seitenwechsel oder Formular verschwunden)
function watch(wc) {
  const id = wc.id;
  const go = () => { if (pending.has(id)) setTimeout(() => offer(id), 500); };
  wc.on('did-navigate', go);
  wc.on('did-navigate-in-page', (_e, _url, isMain) => { if (isMain) go(); });
  wc.once('destroyed', () => pending.delete(id));
}

function init(c) {
  ctx = c;

  // ----- aus Webseiten-Tabs (webview-preload.js) -----
  ipcMain.on('pw:captured', (e, d) => {
    const wc = e.sender;
    if (!isTab(wc) || S().offerPasswords === false || !canCrypt()) return;
    const origin = originOf(wc.getURL());
    if (!origin || !d || typeof d.password !== 'string' || !d.password || d.password.length > 512) return;
    if (never().includes(origin)) return;
    pending.set(wc.id, { origin, username: String(d.username || '').trim().slice(0, 256), password: d.password, time: Date.now() });
  });
  ipcMain.on('pw:confirm', (e) => { if (isTab(e.sender)) offer(e.sender.id); });
  ipcMain.on('pw:manage', (e) => { if (isTab(e.sender)) ctx.send('shortcut', 'passwords'); });

  ipcMain.handle('pw:usernames', (e) => {
    const wc = e.sender;
    if (!isTab(wc) || S().autofillPasswords === false) return { items: [] };
    const origin = originOf(wc.getURL());
    const items = list().filter((x) => x.origin === origin)
      .sort((a, b) => (b.used || 0) - (a.used || 0))
      .map((x) => ({ id: x.id, username: x.username }));
    return { lang: S().lang === 'en' ? 'en' : 'de', items };
  });
  ipcMain.handle('pw:fill', (e, id) => {
    const wc = e.sender;
    if (!isTab(wc)) return null;
    const origin = originOf(wc.getURL());
    const x = list().find((y) => y.id === id && y.origin === origin); // nur für die eigene Website
    if (!x) return null;
    try {
      const password = dec(x.pw);
      x.used = Date.now();
      store.save();
      return { username: x.username, password };
    } catch (_) { return null; }
  });

  // ----- aus der Browser-Oberfläche -----
  ipcMain.handle('pw:decide', (e, d) => {
    if (!fromUI(e) || !d) return false;
    const o = offers.get(d.id);
    offers.delete(d.id);
    if (!o) return false;
    if (d.action === 'never') {
      if (!never().includes(o.origin)) never().push(o.origin);
      store.save();
      return true;
    }
    if (d.action === 'save') {
      const user = typeof d.username === 'string' ? d.username.trim().slice(0, 256) : o.username;
      const x = list().find((y) => y.origin === o.origin && y.username === user);
      if (x) { x.pw = enc(o.password); x.updated = Date.now(); }
      else list().push({ id: crypto.randomUUID(), origin: o.origin, username: user, pw: enc(o.password), created: Date.now(), used: Date.now() });
      store.save();
    }
    return true;
  });
  ipcMain.handle('pw:list', (e) => {
    if (!fromUI(e)) return null;
    return {
      available: canCrypt(),
      items: list().map(({ id, origin, username, created, used }) => ({ id, origin, username, created, used })),
      never: [...never()]
    };
  });
  ipcMain.handle('pw:reveal', (e, id) => {
    if (!fromUI(e)) return null;
    const x = list().find((y) => y.id === id);
    try { return x ? dec(x.pw) : null; } catch (_) { return null; }
  });
  ipcMain.handle('pw:copy', (e, id) => {
    if (!fromUI(e)) return false;
    const x = list().find((y) => y.id === id);
    try { if (x) { clipboard.writeText(dec(x.pw)); return true; } } catch (_) { /* nicht entschlüsselbar */ }
    return false;
  });
  ipcMain.handle('pw:remove', (e, id) => {
    if (!fromUI(e)) return false;
    store.data.passwords = list().filter((y) => y.id !== id);
    store.save();
    return true;
  });
  ipcMain.handle('pw:unnever', (e, origin) => {
    if (!fromUI(e)) return false;
    store.data.pwNever = never().filter((o) => o !== origin);
    store.save();
    return true;
  });
}

module.exports = { init, watch };
