'use strict';
// Lumen als Standard-App unter Windows anmelden (Browser für http/https, Viewer für PDF/HTML/SVG).
// Windows erlaubt seit Windows 10 nicht mehr, dass sich eine App selbst zum Standard macht:
// Lumen trägt sich deshalb als "Registered Application" ein (wie Chrome, Edge, Firefox),
// und der Nutzer wählt Lumen danach in Einstellungen > Apps > Standard-Apps aus.
// Dieselben Schlüssel schreibt auch der Installer (build/installer.nsh) und entfernt sie beim Deinstallieren.
const { app, shell } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_NAME = 'Lumen Browser';
const CLIENT_KEY = 'Software\\Clients\\StartMenuInternet\\' + APP_NAME;
const HTML_EXTS = ['.htm', '.html', '.shtml', '.xht', '.xhtml', '.svg', '.webp'];
const PDF_EXTS = ['.pdf'];

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

// Befehl, mit dem Windows Lumen startet: installierte EXE, portable EXE oder Entwicklungsmodus
function launchCommand() {
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  const base = app.isPackaged ? `"${exe}"` : `"${exe}" "${app.getAppPath()}"`;
  return { exe, base };
}

function regFile() {
  const { exe, base } = launchCommand();
  const q = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  const H = 'HKEY_CURRENT_USER\\';
  const icon = q(exe + ',0');
  const open = q(base + ' "%1"');
  const lines = ['Windows Registry Editor Version 5.00', ''];
  const key = (k, vals) => {
    lines.push('[' + H + k + ']');
    for (const [n, v] of vals) lines.push((n === '' ? '@' : q(n)) + '=' + v);
    lines.push('');
  };
  for (const [prog, desc] of [['LumenHTML', 'Lumen Browser HTML-Dokument'], ['LumenPDF', 'Lumen PDF-Dokument']]) {
    key('Software\\Classes\\' + prog, [['', q(desc)], ['URL Protocol', q('')]]);
    key('Software\\Classes\\' + prog + '\\Application', [['ApplicationName', q(APP_NAME)], ['ApplicationIcon', icon], ['ApplicationCompany', q('Lumen')]]);
    key('Software\\Classes\\' + prog + '\\DefaultIcon', [['', icon]]);
    key('Software\\Classes\\' + prog + '\\shell\\open\\command', [['', open]]);
  }
  key(CLIENT_KEY, [['', q(APP_NAME)]]);
  key(CLIENT_KEY + '\\DefaultIcon', [['', icon]]);
  key(CLIENT_KEY + '\\shell\\open\\command', [['', q(base)]]);
  key(CLIENT_KEY + '\\Capabilities', [['ApplicationName', q(APP_NAME)], ['ApplicationDescription', q('Lumen – eigener Browser mit Lumen Player, News und PDF-Viewer')], ['ApplicationIcon', icon]]);
  key(CLIENT_KEY + '\\Capabilities\\StartMenu', [['StartMenuInternet', q(APP_NAME)]]);
  key(CLIENT_KEY + '\\Capabilities\\URLAssociations', [['http', q('LumenHTML')], ['https', q('LumenHTML')]]);
  key(CLIENT_KEY + '\\Capabilities\\FileAssociations', HTML_EXTS.map((e) => [e, q('LumenHTML')]).concat(PDF_EXTS.map((e) => [e, q('LumenPDF')])));
  key('Software\\RegisteredApplications', [[APP_NAME, q(CLIENT_KEY + '\\Capabilities')]]);
  for (const e of HTML_EXTS) key('Software\\Classes\\' + e + '\\OpenWithProgids', [['LumenHTML', q('')]]);
  for (const e of PDF_EXTS) key('Software\\Classes\\' + e + '\\OpenWithProgids', [['LumenPDF', q('')]]);
  return lines.join('\r\n') + '\r\n';
}

async function register() {
  if (process.platform !== 'win32') throw new Error('Nur unter Windows verfügbar.');
  const file = path.join(os.tmpdir(), 'lumen-standard-apps.reg');
  const body = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(regFile(), 'utf16le')]);
  fs.writeFileSync(file, body);
  const r = await run('reg', ['import', file]);
  try { fs.unlinkSync(file); } catch (_) { /* egal */ }
  if (!r.ok) throw new Error('Windows hat die Anmeldung abgelehnt: ' + (r.stderr.trim() || 'unbekannter Fehler'));
  return status();
}

async function unregister() {
  if (process.platform !== 'win32') return status();
  const del = (k, v) => run('reg', v ? ['delete', 'HKCU\\' + k, '/v', v, '/f'] : ['delete', 'HKCU\\' + k, '/f']);
  await del('Software\\Classes\\LumenHTML');
  await del('Software\\Classes\\LumenPDF');
  await del(CLIENT_KEY);
  await del('Software\\RegisteredApplications', APP_NAME);
  for (const e of HTML_EXTS) await del('Software\\Classes\\' + e + '\\OpenWithProgids', 'LumenHTML');
  for (const e of PDF_EXTS) await del('Software\\Classes\\' + e + '\\OpenWithProgids', 'LumenPDF');
  return status();
}

async function query(key, value) {
  const r = await run('reg', ['query', 'HKCU\\' + key].concat(value ? ['/v', value] : ['/ve']));
  if (!r.ok) return null;
  const m = (value ? new RegExp(value + '\\s+REG_\\w+\\s+(.*)', 'i') : /REG_\w+\s+(.*)/).exec(r.stdout);
  return m ? m[1].trim() : null;
}

async function status() {
  if (process.platform !== 'win32') return { supported: false };
  const registered = !!(await query('Software\\RegisteredApplications', APP_NAME));
  const https = await query('Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', 'ProgId');
  const pdf = await query('Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.pdf\\UserChoice', 'ProgId');
  const cmd = registered ? await query('Software\\Classes\\LumenHTML\\shell\\open\\command', '') : null;
  return {
    supported: true,
    registered,
    browser: https === 'LumenHTML',
    pdf: pdf === 'LumenPDF',
    pathOk: !cmd || cmd.toLowerCase().includes(launchCommand().exe.toLowerCase())
  };
}

function openSettings() {
  return shell.openExternal('ms-settings:defaultapps?registeredAppUser=' + encodeURIComponent(APP_NAME));
}

// Startparameter in öffnbare Adressen umwandeln: http(s)-Links und vorhandene Dateien
function urlsFromArgs(argv) {
  const out = [];
  for (const a of argv.slice(1)) {
    if (!a || a.startsWith('-')) continue;
    if (/^(https?|file):\/\//i.test(a)) { out.push(a); continue; }
    try {
      const p = path.resolve(a);
      if (p === path.resolve(app.getAppPath()) || p === path.resolve(process.execPath)) continue;
      if (fs.statSync(p).isFile()) out.push(require('url').pathToFileURL(p).href);
    } catch (_) { /* kein Pfad */ }
  }
  return out;
}

module.exports = { register, unregister, status, openSettings, urlsFromArgs };
