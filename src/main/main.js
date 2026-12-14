'use strict';
const {
  app, BrowserWindow, session, ipcMain, Menu, MenuItem, clipboard, shell, dialog
} = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./store');
const ext = require('./extensions'); // vor app.ready laden (registriert crx://)
const adblock = require('./adblock');
const webRequestHub = require('./webrequest');
const media = require('./media');
const passwords = require('./passwords');
const defaults = require('./defaults');
const YT = require('../shared/yt');

const PARTITION = 'persist:lumen';
const PLAYER_PARTITION = 'persist:lumenplayer';
const PLAYER_HOST = 'player.lumen.local';
const SRC = path.join(__dirname, '..');

let win = null;
let browseSes = null;
let playerSes = null;

// Wie ein normales Chrome auftreten (Google & Co. sperren sonst "Electron")
const PLAT = process.platform === 'win32' ? 'Windows NT 10.0; Win64; x64'
  : process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'X11; Linux x86_64';
const UA = `Mozilla/5.0 (${PLAT}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;
app.userAgentFallback = UA;
// Hardwarebeschleunigung abschaltbar (Einstellungen > System): hilft bei weissen Seiten durch Grafiktreiber.
// Muss vor app.ready passieren, darum direkt aus der Datei gelesen.
try {
  const saved = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'lumen-data.json'), 'utf8'));
  if (saved && saved.settings && saved.settings.hwAccel === false) app.disableHardwareAcceleration();
} catch (_) { /* erster Start */ }
// Nur für den automatischen Selbsttest: Test-Domain auf den lokalen Test-Server umleiten
if (process.env.LUMEN_SELFTEST) app.commandLine.appendSwitch('host-resolver-rules', 'MAP *.lumen-test.com 127.0.0.1');

// ---------- Google-Anmeldung ----------
// Google sperrt Anmeldungen in eingebetteten Chromium-Browsern (Electron) mit "Browser nicht sicher".
// Lösung wie bei anderen Electron-Browsern: Nur auf accounts.google.com als aktueller Firefox auftreten
// (Firefox wird von Google akzeptiert, und es werden keine Chromium-Client-Hints mitgeschickt).
const FF_PLAT = process.platform === 'win32' ? 'Windows NT 10.0; Win64; x64'
  : process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10.15' : 'X11; Linux x86_64';
const FF_VER = 128 + Math.floor((Date.now() - Date.UTC(2024, 6, 9)) / (28 * 864e5)) - 1; // aktuelle Firefox-Version schätzen (4-Wochen-Rhythmus)
const FF_UA = `Mozilla/5.0 (${FF_PLAT}; rv:${FF_VER}.0) Gecko/20100101 Firefox/${FF_VER}.0`;
const isGoogleLogin = (url) => { try { return new URL(url).hostname === 'accounts.google.com'; } catch (_) { return false; } };

function setupGoogleLogin() {
  webRequestHub.addHandler('onBeforeSendHeaders', (d, cb) => {
    if (!d.url.startsWith('https://accounts.google.com/')) return cb({});
    const h = d.requestHeaders;
    for (const k of Object.keys(h)) {
      if (/^user-agent$/i.test(k) || /^sec-ch-ua/i.test(k)) delete h[k];
    }
    h['User-Agent'] = FF_UA;
    cb({ requestHeaders: h });
  }, ['https://accounts.google.com/*']); // nur dort – alle anderen Anfragen bleiben unberührt
}

// ---------- Fehlerprotokoll (lumen-error.log im Datenordner) ----------
function logError(kind, err) {
  try {
    const line = `[${new Date().toISOString()}] ${kind}: ${err && err.stack || JSON.stringify(err)}\n`;
    fs.appendFileSync(path.join(app.getPath('userData'), 'lumen-error.log'), line);
  } catch (_) { /* egal */ }
}
process.on('uncaughtException', (e) => logError('uncaughtException', e));
process.on('unhandledRejection', (e) => logError('unhandledRejection', e));
app.on('render-process-gone', (_e, _wc, d) => logError('render-process-gone', d));
app.on('child-process-gone', (_e, d) => logError('child-process-gone', d));

// ---------- Sprache (Deutsch / English) für Menüs und Dialoge des Hauptprozesses ----------
const isEN = () => ((store.data.settings || {}).lang === 'en');
const MAIN_EN = {
  'Ablehnen': 'Deny', 'Hinzufügen': 'Add', 'Abbrechen': 'Cancel',
  'Erweiterung hinzufügen': 'Add extension', '„%s“ zu Lumen hinzufügen?': 'Add “%s” to Lumen?',
  'Berechtigungen:': 'Permissions:', '„%s“ möchte zusätzliche Berechtigungen': '“%s” wants additional permissions',
  'Keine gültige Erweiterungs-ID gefunden. Füge den Link aus dem Chrome Web Store ein.': 'No valid extension ID found. Paste the link from the Chrome Web Store.',
  'Im gewählten Ordner liegt kein manifest.json.': 'The selected folder has no manifest.json.',
  'Link in neuem Tab öffnen': 'Open link in new tab', 'Link im Hintergrund-Tab öffnen': 'Open link in background tab',
  '▶  Im Lumen Player abspielen': '▶  Play in Lumen Player', 'Zur Lumen-Warteschlange hinzufügen': 'Add to Lumen queue',
  'Link-Adresse kopieren': 'Copy link address', 'Bild in neuem Tab öffnen': 'Open image in new tab',
  'Bild speichern unter …': 'Save image as …', 'Bild kopieren': 'Copy image', 'Bildadresse kopieren': 'Copy image address',
  'Rückgängig': 'Undo', 'Wiederholen': 'Redo', 'Ausschneiden': 'Cut', 'Kopieren': 'Copy', 'Einfügen': 'Paste',
  'Alles auswählen': 'Select all', 'Zurück': 'Back', 'Vorwärts': 'Forward', 'Neu laden': 'Reload',
  'Seite als Lesezeichen speichern': 'Bookmark this page', 'Im Standardbrowser öffnen': 'Open in default browser',
  'Untersuchen': 'Inspect', 'Erlauben': 'Allow', 'Blockieren': 'Block', 'Berechtigung': 'Permission',
  'Entscheidung für diese Website merken': 'Remember this decision for this site',
  'Entpackte Erweiterung wählen (Ordner mit manifest.json)': 'Choose an unpacked extension (folder with manifest.json)'
};
const tt = (s) => (isEN() && MAIN_EN[s]) || s;
const PERM_EN = { media: 'camera/microphone', geolocation: 'your location', notifications: 'notifications', midi: 'MIDI devices', midiSysex: 'MIDI devices', 'clipboard-read': 'the clipboard' };
const localizeMenu = (tpl) => tpl.map((i) => (i.label ? { ...i, label: tt(i.label) } : i));

const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    defaults.urlsFromArgs(argv).forEach((url) => send('tab:open', { url, active: true }));
  });
}

// ---------- Berechtigungen ----------
const AUTO_ALLOW = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'keyboardLock']);
const ASK = {
  media: 'Kamera/Mikrofon', geolocation: 'deinen Standort', notifications: 'Benachrichtigungen',
  midi: 'MIDI-Geräte', midiSysex: 'MIDI-Geräte', 'clipboard-read': 'die Zwischenablage'
};
function setupPermissions(s) {
  s.setPermissionRequestHandler((wc, perm, cb, details) => {
    if (AUTO_ALLOW.has(perm)) return cb(true);
    if (!ASK[perm]) return cb(false);
    let origin;
    try { origin = new URL(details.requestingUrl || wc.getURL()).origin; } catch (_) { return cb(false); }
    const key = origin + '|' + perm;
    if (key in store.data.permissions) return cb(!!store.data.permissions[key]);
    dialog.showMessageBox(win, {
      type: 'question', buttons: [tt('Erlauben'), tt('Blockieren')], defaultId: 1, cancelId: 1,
      title: tt('Berechtigung'),
      message: isEN() ? `${origin} wants to access ${PERM_EN[perm]}.` : `${origin} möchte auf ${ASK[perm]} zugreifen.`,
      checkboxLabel: tt('Entscheidung für diese Website merken'), checkboxChecked: true
    }).then((r) => {
      const ok = r.response === 0;
      if (r.checkboxChecked) { store.data.permissions[key] = ok; store.save(); }
      cb(ok);
    }).catch(() => cb(false));
  });
}

// ---------- Downloads ----------
let dlSeq = 0;
const dlItems = new Map(); // Download-ID → DownloadItem (zum Abbrechen)
function setupDownloads(s) {
  s.on('will-download', (_e, item) => {
    const id = ++dlSeq;
    dlItems.set(id, item);
    item.once('done', () => dlItems.delete(id));
    const base = () => ({ id, name: item.getFilename(), url: item.getURL(), total: item.getTotalBytes(), received: item.getReceivedBytes(), path: item.getSavePath() });
    send('download', { ...base(), state: 'progressing' });
    item.on('updated', (_ev, state) => send('download', { ...base(), state: state === 'interrupted' ? 'interrupted' : (item.isPaused() ? 'paused' : 'progressing') }));
    item.once('done', (_ev, state) => send('download', { ...base(), state }));
  });
}

// ---------- Lumen Player: eigene https-Herkunft, damit YouTube-Einbettungen sauber funktionieren ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json'
};
function setupPlayerProtocol(s) {
  s.protocol.handle('https', async (req) => {
    const u = new URL(req.url);
    if (u.hostname === PLAYER_HOST) {
      let p = decodeURIComponent(u.pathname);
      if (p === '/' || p === '') p = '/index.html';
      const base = p.startsWith('/shared/') ? SRC : path.join(SRC, 'player');
      const file = path.normalize(path.join(base, p));
      if (!file.startsWith(base)) return new Response('Forbidden', { status: 403 });
      try {
        const data = await fs.promises.readFile(file);
        return new Response(data, { headers: { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' } });
      } catch (_) {
        return new Response('Nicht gefunden', { status: 404 });
      }
    }
    return s.fetch(req, { bypassCustomProtocolHandlers: true });
  });
}

// ---------- Netzwerk-Helfer (News, Suchvorschläge) ----------
async function fetchText(url, ms = 12000) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Nur http/https erlaubt');
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await browseSes.fetch(url, {
      signal: ctrl.signal,
      headers: { 'user-agent': UA, 'accept-language': 'de-CH,de;q=0.9,en;q=0.8', accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, */*;q=0.8' }
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    let cs = (/charset=["']?([\w-]+)/i.exec(r.headers.get('content-type') || '') || [])[1];
    if (!cs) cs = (/encoding=["']([\w-]+)["']/i.exec(buf.subarray(0, 300).toString('latin1')) || [])[1];
    let dec;
    try { dec = new TextDecoder(cs || 'utf-8'); } catch (_) { dec = new TextDecoder('utf-8'); }
    return dec.decode(buf);
  } finally {
    clearTimeout(tm);
  }
}

async function suggest(q, engine) {
  q = String(q || '').slice(0, 200);
  if (!q.trim()) return [];
  const e = encodeURIComponent(q);
  let url;
  if (engine === 'google' || engine === 'youtube' || engine === 'custom') url = `https://suggestqueries.google.com/complete/search?client=firefox&hl=${isEN() ? 'en' : 'de'}&ie=utf-8&oe=utf-8${engine === 'youtube' ? '&ds=yt' : ''}&q=${e}`;
  else if (engine === 'bing') url = `https://api.bing.com/osjson.aspx?query=${e}`;
  else if (engine === 'wikipedia') url = `https://${isEN() ? 'en' : 'de'}.wikipedia.org/w/api.php?action=opensearch&format=json&limit=8&search=${e}`;
  else url = `https://duckduckgo.com/ac/?q=${e}&type=list`;
  try {
    const j = JSON.parse(await fetchText(url, 4000));
    return Array.isArray(j) && Array.isArray(j[1]) ? j[1].slice(0, 8).map(String) : [];
  } catch (_) {
    return [];
  }
}

// ---------- Kontextmenü in Webseiten ----------
const ENGINE_NAMES = { google: 'Google', bing: 'Bing', duckduckgo: 'DuckDuckGo', brave: 'Brave', ecosia: 'Ecosia', startpage: 'Startpage', qwant: 'Qwant', youtube: 'YouTube', wikipedia: 'Wikipedia', custom: 'eigener Suche' };
const nav = (wc) => wc.navigationHistory || null;
const canBack = (wc) => { try { return nav(wc) ? nav(wc).canGoBack() : wc.canGoBack(); } catch (_) { return false; } };
const canFwd = (wc) => { try { return nav(wc) ? nav(wc).canGoForward() : wc.canGoForward(); } catch (_) { return false; } };

function contextMenu(wc, p) {
  const isPlayer = wc.session === playerSes;
  const tpl = [];
  const sep = () => { if (tpl.length && tpl[tpl.length - 1].type !== 'separator') tpl.push({ type: 'separator' }); };

  if (p.misspelledWord && p.dictionarySuggestions && p.dictionarySuggestions.length) {
    p.dictionarySuggestions.slice(0, 5).forEach((s) => tpl.push({ label: s, click: () => wc.replaceMisspelling(s) }));
    sep();
  }
  if (p.linkURL && /^(https?|chrome-extension):/i.test(p.linkURL)) {
    const yt = YT.parse(p.linkURL);
    tpl.push(
      { label: 'Link in neuem Tab öffnen', click: () => send('tab:open', { url: p.linkURL, active: true, noLumen: true }) },
      { label: 'Link im Hintergrund-Tab öffnen', click: () => send('tab:open', { url: p.linkURL, active: false, noLumen: true }) }
    );
    if (yt) {
      tpl.push(
        { label: '▶  Im Lumen Player abspielen', click: () => send('lumen:play', yt) },
        { label: 'Zur Lumen-Warteschlange hinzufügen', click: () => send('lumen:queue', yt) }
      );
    }
    tpl.push({ label: 'Link-Adresse kopieren', click: () => clipboard.writeText(p.linkURL) });
    sep();
  }
  if (p.mediaType === 'image' && p.srcURL) {
    tpl.push(
      { label: 'Bild in neuem Tab öffnen', click: () => send('tab:open', { url: p.srcURL, active: true }) },
      { label: 'Bild speichern unter …', click: () => wc.downloadURL(p.srcURL) },
      { label: 'Bild kopieren', click: () => wc.copyImageAt(p.x, p.y) },
      { label: 'Bildadresse kopieren', click: () => clipboard.writeText(p.srcURL) }
    );
    sep();
  }
  if (p.isEditable) {
    const f = p.editFlags || {};
    tpl.push(
      { label: 'Rückgängig', role: 'undo', enabled: !!f.canUndo },
      { label: 'Wiederholen', role: 'redo', enabled: !!f.canRedo },
      { type: 'separator' },
      { label: 'Ausschneiden', role: 'cut', enabled: !!f.canCut },
      { label: 'Kopieren', role: 'copy', enabled: !!f.canCopy },
      { label: 'Einfügen', role: 'paste', enabled: !!f.canPaste },
      { label: 'Alles auswählen', role: 'selectAll' }
    );
    sep();
  } else if (p.selectionText && p.selectionText.trim()) {
    const sel = p.selectionText.trim();
    const short = sel.length > 30 ? sel.slice(0, 30) + '…' : sel;
    const eng = ENGINE_NAMES[(store.data.settings || {}).engine] || 'Google';
    tpl.push(
      { label: 'Kopieren', role: 'copy' },
      { label: isEN() ? `Search ${eng === 'eigener Suche' ? 'custom search' : eng} for “${short}”` : `Mit ${eng} nach „${short}“ suchen`, click: () => send('search', { q: sel }) }
    );
    sep();
  }
  if (!isPlayer && !p.isEditable) {
    tpl.push(
      { label: 'Zurück', enabled: canBack(wc), click: () => (nav(wc) ? nav(wc).goBack() : wc.goBack()) },
      { label: 'Vorwärts', enabled: canFwd(wc), click: () => (nav(wc) ? nav(wc).goForward() : wc.goForward()) },
      { label: 'Neu laden', click: () => wc.reload() },
      { type: 'separator' },
      { label: 'Seite als Lesezeichen speichern', click: () => send('shortcut', 'bookmark') },
      { label: 'Im Standardbrowser öffnen', click: () => shell.openExternal(wc.getURL()) }
    );
    sep();
  }
  const menu = Menu.buildFromTemplate(localizeMenu(tpl));
  // Kontextmenü-Einträge von Erweiterungen (chrome.contextMenus)
  const extItems = isPlayer ? [] : ext.contextItems(wc, p);
  if (extItems.length) {
    extItems.forEach((it) => menu.append(it));
    menu.append(new MenuItem({ type: 'separator' }));
  }
  menu.append(new MenuItem({ label: tt('Untersuchen'), click: () => wc.inspectElement(p.x, p.y) }));
  menu.popup({ window: win });
}

// ---------- Tastenkürzel (auch wenn eine Webseite den Fokus hat) ----------
function shortcutFor(input) {
  const c = input.control || input.meta;
  const s = input.shift, a = input.alt;
  const k = (input.key || '').toLowerCase();
  const code = input.code || '';
  if (input.key === 'F11') return 'fullscreen';
  if (c && !a) {
    if (/^Digit[1-9]$/.test(code) && !s) return 'tab-' + code.slice(5);
    if (code === 'NumpadAdd' || k === '+' || (k === '=' && !s)) return 'zoom-in';
    if (code === 'NumpadSubtract' || k === '-') return 'zoom-out';
    if ((k === '0' && !s) || code === 'Numpad0') return 'zoom-reset';
    switch (k) {
      case 't': return s ? 'reopen-tab' : 'new-tab';
      case 'n': return s ? null : 'new-tab';
      case 'w': case 'f4': return 'close-tab';
      case 'tab': return s ? 'prev-tab' : 'next-tab';
      case 'pagedown': return 'next-tab';
      case 'pageup': return 'prev-tab';
      case 'l': case 'e': case 'k': return 'focus-omnibox';
      case 'r': return s ? 'hard-reload' : 'reload';
      case 'd': return 'bookmark';
      case 'b': return s ? 'toggle-bookmarks-bar' : null;
      case 'o': return s ? 'bookmarks' : 'open-file';
      case 'h': return 'history';
      case 'j': return 'downloads';
      case 'f': return 'find';
      case 'y': return s ? 'lumen-player' : null;
      case ',': return 'settings';
      case 'i': return s ? 'devtools' : null;
      default: return null;
    }
  }
  if (a && !c) {
    if (input.key === 'ArrowLeft') return 'back';
    if (input.key === 'ArrowRight') return 'forward';
    if (input.key === 'Home') return 'home';
  }
  if (!c && !a) {
    if (input.key === 'F5') return s ? 'hard-reload' : 'reload';
    if (input.key === 'F6') return 'focus-omnibox';
    if (input.key === 'F12') return 'devtools';
    if (input.key === 'Escape') return 'escape';
    if (input.key === 'F3') return s ? 'find-prev' : 'find-next';
  }
  return null;
}

function handleInput(ev, input) {
  if (input.type !== 'keyDown') return;
  const cmd = shortcutFor(input);
  if (!cmd) return;
  if (cmd === 'fullscreen') {
    ev.preventDefault();
    if (win) win.setFullScreen(!win.isFullScreen());
    return;
  }
  if (cmd !== 'escape') ev.preventDefault();
  send('shortcut', cmd);
}

// ---------- Fenster ----------
function createWindow() {
  const b = store.data.window || {};
  win = new BrowserWindow({
    width: b.width || 1400,
    height: b.height || 900,
    x: b.x, y: b.y,
    minWidth: 720, minHeight: 480,
    backgroundColor: '#09090b',
    title: 'Lumen Browser',
    icon: path.join(SRC, 'assets', 'icon.png'),
    show: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin' ? undefined : { color: '#09090b', symbolColor: '#f1efea', height: 42 },
    trafficLightPosition: { x: 14, y: 14 },
    webPreferences: {
      preload: path.join(SRC, 'ui', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: false, // Preload braucht das Modul für die Erweiterungs-Knöpfe (<browser-action-list>)
      spellcheck: true
    }
  });
  if (b.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(SRC, 'ui', 'index.html'));

  win.webContents.on('will-attach-webview', (e, wp, params) => {
    delete wp.preload;
    // Kleines Skript nur für Webseiten-Tabs: tarnt sich auf accounts.google.com als Firefox
    if (params.partition === PARTITION) wp.preload = path.join(SRC, 'main', 'webview-preload.js');
    wp.nodeIntegration = false;
    wp.nodeIntegrationInSubFrames = false;
    wp.plugins = true; // eingebauter PDF-Viewer von Chromium
    wp.contextIsolation = true;
    wp.sandbox = true; // nötig für die Erweiterungs-Schnittstellen in Webseiten
    if (params.partition !== PARTITION && params.partition !== PLAYER_PARTITION) e.preventDefault();
    if (params.src && !/^(https?:|chrome-extension:|about:|data:|view-source:|file:)/i.test(params.src)) e.preventDefault();
  });
  // Jeder Webseiten-Tab wird für Erweiterungen sichtbar (chrome.tabs)
  win.webContents.on('did-attach-webview', (_e, wc) => ext.addTab(wc, win));
  win.webContents.on('will-navigate', (e) => e.preventDefault()); // Oberfläche selbst nie wegnavigieren
  win.webContents.on('context-menu', (_e, p) => {
    if (!p.isEditable) return;
    const f = p.editFlags || {};
    Menu.buildFromTemplate(localizeMenu([
      { label: 'Ausschneiden', role: 'cut', enabled: !!f.canCut },
      { label: 'Kopieren', role: 'copy', enabled: !!f.canCopy },
      { label: 'Einfügen', role: 'paste', enabled: !!f.canPaste },
      { type: 'separator' },
      { label: 'Alles auswählen', role: 'selectAll' }
    ])).popup({ window: win });
  });
  win.on('enter-full-screen', () => send('win:fullscreen', true));
  win.on('leave-full-screen', () => send('win:fullscreen', false));
  win.on('close', () => {
    store.data.window = { ...win.getNormalBounds(), maximized: win.isMaximized() };
    store.save();
  });
  win.on('closed', () => { win = null; });
}

app.on('web-contents-created', (_e, wc) => {
  wc.on('before-input-event', handleInput);
  if (browseSes && wc.session === browseSes) passwords.watch(wc);
  if (wc.getType() !== 'webview') return;

  wc.setWindowOpenHandler(({ url, disposition, features }) => {
    // Echte Popups (z. B. Login-Fenster) als eigenes Fenster, alles andere als Tab
    if (disposition === 'new-window' && features) {
      return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true, backgroundColor: '#ffffff' } };
    }
    send('tab:open', { url, active: disposition !== 'background-tab', noLumen: wc.session === playerSes });
    return { action: 'deny' };
  });
  wc.on('context-menu', (_ev, p) => contextMenu(wc, p));

  const lumenRedirect = (ev, url) => {
    if (wc.session !== browseSes || !(store.data.settings || {}).autoLumen) return;
    const yt = YT.parse(url);
    if (!yt) return;
    let cur = '';
    try { cur = new URL(wc.getURL()).hostname; } catch (_) { /* leer */ }
    if (/youtube\.com$|youtu\.be$/.test(cur)) return; // innerhalb von YouTube normal weiter surfen
    ev.preventDefault();
    send('lumen:play', yt);
  };
  wc.on('will-navigate', (ev, url) => lumenRedirect(ev, url));
  wc.on('will-redirect', (ev, url) => lumenRedirect(ev, url));
});

// ---------- IPC ----------
function registerIpc() {
  const KEYS = new Set(['settings', 'bookmarks', 'session']);
  ipcMain.handle('store:get', () => ({ settings: store.data.settings, bookmarks: store.data.bookmarks, session: store.data.session }));
  ipcMain.handle('store:set', (_e, key, val) => {
    if (!KEYS.has(key)) return false;
    store.data[key] = val;
    store.save();
    return true;
  });

  ipcMain.handle('history:get', () => store.data.history);
  ipcMain.handle('history:add', (_e, it) => {
    if (!it || !/^https?:/i.test(it.url || '')) return;
    const h = store.data.history;
    const top = h[0];
    if (top && top.url === it.url) {
      if (it.title) top.title = it.title;
      if (it.favicon) top.favicon = it.favicon;
      top.time = Date.now();
    } else {
      h.unshift({ url: it.url, title: it.title || '', favicon: it.favicon || null, time: Date.now() });
      if (h.length > 3000) h.length = 3000;
    }
    store.save();
  });
  ipcMain.handle('history:remove', (_e, time) => {
    store.data.history = store.data.history.filter((x) => x.time !== time);
    store.save();
  });
  ipcMain.handle('history:clear', () => { store.data.history = []; store.save(); });

  ipcMain.handle('net:text', (_e, url) => fetchText(url));
  ipcMain.handle('suggest', (_e, q, engine) => suggest(q, engine));

  ipcMain.handle('ext:list', () => ext.list());
  ipcMain.handle('ext:install', (_e, input) => ext.installFromStore(input));
  ipcMain.handle('ext:unpacked', async () => {
    const r = await dialog.showOpenDialog(win, { title: tt('Entpackte Erweiterung wählen (Ordner mit manifest.json)'), properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return ext.loadUnpacked(r.filePaths[0]);
  });
  ipcMain.handle('ext:toggle', (_e, key, on) => ext.toggle(key, on));
  ipcMain.handle('ext:remove', (_e, key) => ext.remove(key));
  ipcMain.handle('ext:update', () => ext.updateAll());
  // Video-Downloader
  ipcMain.handle('media:list', (_e, wcId) => media.list(wcId));
  ipcMain.handle('media:download', (_e, wcId, itemId, variant) => media.download(wcId, itemId, variant));
  ipcMain.handle('dl:cancel', (_e, id) => {
    if (media.cancel(id)) return true;
    const it = dlItems.get(id);
    if (it) { it.cancel(); return true; }
    return false;
  });
  ipcMain.on('net:preconnect', (_e, origin) => {
    try { const u = new URL(origin); if (/^https?:$/.test(u.protocol)) browseSes.preconnect({ url: u.origin, numSockets: 1 }); } catch (_) { /* egal */ }
  });
  ipcMain.on('ext:select', (_e, wcId) => ext.selectTab(wcId));
  ipcMain.on('ext:tab-ready', (_e, req, wcId) => ext.tabReady(req, wcId));

  ipcMain.handle('adblock:state', (_e, url) => adblock.state(url));
  ipcMain.handle('adblock:count', (_e, wcId) => adblock.count(wcId));
  ipcMain.handle('adblock:enable', (_e, on) => adblock.setEnabled(on));
  ipcMain.handle('adblock:allow', (_e, host, allow) => adblock.setAllowed(host, allow));

  ipcMain.handle('win:isFullscreen', () => (win ? win.isFullScreen() : false));
  ipcMain.handle('win:toggleFullscreen', () => { if (win) win.setFullScreen(!win.isFullScreen()); });
  ipcMain.handle('win:overlay', (_e, o) => {
    if (!win || process.platform === 'darwin') return;
    try { win.setTitleBarOverlay({ color: o.color, symbolColor: o.symbolColor, height: 42 }); } catch (_) { /* ältere Plattform */ }
  });

  ipcMain.handle('shell:openExternal', (_e, url) => {
    if (/^(https?|mailto):/i.test(url || '')) return shell.openExternal(url);
  });
  ipcMain.handle('shell:showItem', (_e, p) => { if (p) shell.showItemInFolder(p); });

  ipcMain.handle('data:clear', async (_e, what) => {
    if (what === 'history') { store.data.history = []; store.save(); }
    if (what === 'cache') { await browseSes.clearCache(); await playerSes.clearCache(); }
    if (what === 'cookies') {
      await browseSes.clearStorageData();
      store.data.permissions = {};
      store.save();
    }
    return true;
  });

  ipcMain.handle('file:open', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: isEN() ? 'Open file' : 'Datei öffnen',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: isEN() ? 'Viewable files' : 'Anzeigbare Dateien', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico', 'mp4', 'webm', 'mkv', 'mov', 'mp3', 'wav', 'ogg', 'oga', 'opus', 'flac', 'm4a', 'aac', 'txt', 'md', 'json', 'xml', 'csv', 'log', 'html', 'htm'] },
        { name: 'PDF', extensions: ['pdf'] },
        { name: isEN() ? 'All files' : 'Alle Dateien', extensions: ['*'] }
      ]
    });
    if (r.canceled) return [];
    return r.filePaths.map((p) => require('url').pathToFileURL(p).href);
  });
  ipcMain.handle('defaults:status', () => defaults.status().catch(() => ({ supported: false })));
  ipcMain.handle('defaults:register', async () => { const s = await defaults.register(); await defaults.openSettings(); return s; });
  ipcMain.handle('defaults:unregister', () => defaults.unregister());
  ipcMain.handle('defaults:settings', () => defaults.openSettings());

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome,
    node: process.versions.node, platform: process.platform, userData: app.getPath('userData')
  }));
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  store.init(app.getPath('userData'));
  browseSes = session.fromPartition(PARTITION);
  playerSes = session.fromPartition(PLAYER_PARTITION);
  for (const s of [browseSes, playerSes, session.defaultSession]) {
    s.setUserAgent(UA, 'de-CH,de,en-US,en');
    setupPermissions(s);
    setupDownloads(s);
  }
  try { browseSes.setSpellCheckerLanguages(['de-CH', 'de', 'en-US']); } catch (_) { /* nicht überall verfügbar */ }
  webRequestHub.install(browseSes); // einzige Stelle mit session.webRequest (siehe webrequest.js)
  setupGoogleLogin();
  setupPlayerProtocol(playerSes);
  registerIpc();
  passwords.init({ getWin: () => win, browseSes, send });
  ext.bindUi({
    create: (d) => send('ext:create-tab', d),
    select: (wcId) => send('ext:select-tab', wcId),
    remove: (wcId) => send('ext:remove-tab', wcId)
  });
  // Schneller Start: Das Fenster erscheint sofort, Erweiterungen laden parallel im Hintergrund.
  // Nur der erste Webseiten-Tab wartet kurz darauf (ext:ready), damit Content-Scripts dort schon greifen.
  startTimes.ready = Date.now();
  const extReady = ext.init({
    session: browseSes, uiSession: session.defaultSession, userData: app.getPath('userData'),
    getWin: () => win, send, tt
  }).catch((e) => console.error('[ext]', e)).finally(() => { startTimes.extensions = Date.now(); });
  ipcMain.handle('ext:ready', () => Promise.race([extReady, new Promise((r) => setTimeout(r, 2500))]).then(() => true));
  adblock.init({ session: browseSes, userData: app.getPath('userData'), send }).catch((e) => console.error('[adblock]', e));
  media.init({ session: browseSes, send, nextId: () => ++dlSeq });
  createWindow();
  win.once('show', () => { startTimes.window = Date.now(); });
  if (process.env.LUMEN_SELFTEST) require('./selftest').run({ getWin: () => win, browseSes, ext, adblock, startTimes, extReady, media });
  const startUrls = defaults.urlsFromArgs(process.argv).concat(pendingOpen.splice(0));
  if (startUrls.length) win.webContents.once('did-finish-load', () => setTimeout(() => startUrls.forEach((url) => send('tab:open', { url, active: true })), 300));
});

const pendingOpen = [];
const startTimes = { process: Date.now() - Math.round(process.uptime() * 1000) };
app.on('open-file', (e, p) => { e.preventDefault(); const url = require('url').pathToFileURL(p).href; if (win) send('tab:open', { url, active: true }); else pendingOpen.push(url); });
app.on('open-url', (e, url) => { e.preventDefault(); if (win) send('tab:open', { url, active: true }); else pendingOpen.push(url); });

app.on('before-quit', () => store.flush());
app.on('window-all-closed', () => { store.flush(); app.quit(); });
