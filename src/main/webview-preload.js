'use strict';
// Läuft in jedem Webseiten-Tab vor der Seite, tut aber nur auf accounts.google.com etwas:
// Dort sieht die Seite einen aktuellen Firefox, passend zum Firefox-User-Agent, den der
// Hauptprozess für diese Domain schickt. So akzeptiert Google die Anmeldung.
// (Ersetzt das frühere Umschalten per setUserAgent, das Electron beim Zurückleiten abstürzen liess.)
const { contextBridge, ipcRenderer } = require('electron');

if (location.hostname === 'accounts.google.com' && contextBridge && typeof contextBridge.executeInMainWorld === 'function') {
  const p = process.platform;
  const uaPlat = p === 'win32' ? 'Windows NT 10.0; Win64; x64' : p === 'darwin' ? 'Macintosh; Intel Mac OS X 10.15' : 'X11; Linux x86_64';
  const navPlat = p === 'win32' ? 'Win32' : p === 'darwin' ? 'MacIntel' : 'Linux x86_64';
  const appVer = p === 'win32' ? '5.0 (Windows)' : p === 'darwin' ? '5.0 (Macintosh)' : '5.0 (X11)';
  const v = 128 + Math.floor((Date.now() - Date.UTC(2024, 6, 9)) / (28 * 864e5)) - 1;
  const ua = `Mozilla/5.0 (${uaPlat}; rv:${v}.0) Gecko/20100101 Firefox/${v}.0`;
  try {
    contextBridge.executeInMainWorld({
      func: (ua, navPlat, appVer) => {
        const def = (k, val) => {
          try { Object.defineProperty(Navigator.prototype, k, { get: () => val, configurable: true }); } catch (e) { /* egal */ }
        };
        def('userAgent', ua);
        def('appVersion', appVer);
        def('platform', navPlat);
        def('vendor', '');
        def('userAgentData', undefined);
      },
      args: [ua, navPlat, appVer]
    });
  } catch (_) { /* ältere Electron-Version: nur die Header-Anpassung greift */ }
}

// ---------- Passwörter ----------
// Erkennt Anmeldungen (Formular, Klick auf Anmelden, Enter) und meldet sie dem Hauptprozess.
// Der fragt erst nach, wenn die Anmeldung wirklich abgeschickt wurde. Beim Klick in ein
// Anmeldefeld zeigt Lumen gespeicherte Konten an – ausgefüllt wird erst nach deiner Auswahl.
(function passwords() {
  if (!/^https?:$/.test(location.protocol)) return;
  const TXT = {
    de: { head: 'Gespeicherte Anmeldungen', manage: 'Passwörter verwalten', nouser: '(kein Benutzername)' },
    en: { head: 'Saved sign-ins', manage: 'Manage passwords', nouser: '(no username)' }
  };
  const visible = (el) => !!(el && el.isConnected && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
  const pwFields = (root) => [...(root || document).querySelectorAll('input[type=password]')].filter(visible);
  const isUserInput = (el) => el instanceof HTMLInputElement && /^(text|email|tel|)$/.test(el.type);
  const looksUser = (el) => isUserInput(el) && (el.type === 'email' || /user|mail|login|identifier|account|konto|benutzer/i.test([el.name, el.id, el.autocomplete, el.placeholder].join(' ')));
  let lastSent = '';
  let filled = '';

  function userFieldFor(pw) {
    const scope = (pw && pw.form) || document;
    const cands = [...scope.querySelectorAll('input')].filter((i) => isUserInput(i) && visible(i));
    const ac = cands.find((i) => /username|email/.test(i.autocomplete || ''));
    if (ac) return ac;
    let best = null;
    for (const i of cands) if (!pw || (i.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING)) best = i;
    return best || cands.find(looksUser) || null;
  }
  function rememberedUser() { try { return sessionStorage.getItem('__lumenUser') || ''; } catch (_) { return ''; } }

  function capture() {
    const pws = pwFields().filter((p) => p.value);
    if (!pws.length) return;
    const vals = pws.map((p) => p.value);
    let password = vals[0];
    if (vals.length >= 2 && vals[vals.length - 1] === vals[vals.length - 2]) password = vals[vals.length - 1]; // Registrierung / neues Passwort
    else if (vals.length === 3) password = vals[1];
    const uf = userFieldFor(pws[0]);
    const username = (uf && uf.value.trim()) || rememberedUser();
    const key = username + '\u0000' + password;
    if (key === lastSent || key === filled) return;
    lastSent = key;
    ipcRenderer.send('pw:captured', { username, password });
    // Formular weg (z. B. Single-Page-Login)? Dann gilt die Anmeldung als abgeschickt.
    [1500, 4000].forEach((ms) => setTimeout(() => {
      if (!pwFields().some((p) => p.value === password)) ipcRenderer.send('pw:confirm');
    }, ms));
  }

  // Benutzername merken für zweistufige Anmeldungen (erst E-Mail, dann Passwort)
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (looksUser(t) && t.value.trim()) { try { sessionStorage.setItem('__lumenUser', t.value.trim()); } catch (_) { /* egal */ } }
  }, true);
  document.addEventListener('submit', capture, true);
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest && e.target.closest('button,input[type=submit],input[type=button],[role=button]');
    if (b && pwFields().some((p) => p.value)) setTimeout(capture, 0);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement && pwFields().some((p) => p.value)) setTimeout(capture, 0);
  }, true);

  // ----- Vorschläge beim Klick in ein Anmeldefeld -----
  let host = null;
  let hideT = null;
  function close() { if (host) { host.remove(); host = null; } }
  function setVal(el, v) {
    if (!el) return;
    const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    el.focus();
    d.set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  async function fill(id, target) {
    const c = await ipcRenderer.invoke('pw:fill', id).catch(() => null);
    if (!c) return;
    const pw = target.type === 'password' ? target : pwFields(target.form || document)[0] || pwFields()[0];
    const uf = target.type !== 'password' ? target : userFieldFor(pw);
    filled = (c.username || '') + '\u0000' + c.password;
    if (uf && c.username) setVal(uf, c.username);
    if (pw) setVal(pw, c.password);
    if (!pw && c.username) { try { sessionStorage.setItem('__lumenUser', c.username); } catch (_) { /* egal */ } }
  }
  function show(target, data) {
    close();
    const T = TXT[data.lang] || TXT.de;
    const r = target.getBoundingClientRect();
    host = document.createElement('lumen-pw');
    const root = host.attachShadow({ mode: 'closed' });
    const w = Math.max(r.width, 260);
    const left = Math.min(Math.max(8, r.left), innerWidth - w - 8);
    const top = r.bottom + 6 + 220 > innerHeight ? Math.max(8, r.top - 6 - Math.min(220, 52 + data.items.length * 46)) : r.bottom + 6;
    root.innerHTML = `<style>
      :host{all:initial}
      .m{position:fixed;z-index:2147483647;left:${left}px;top:${top}px;width:${w}px;max-height:220px;overflow:auto;background:#141417;color:#f1efea;border:1px solid #2a2a30;border-radius:14px;box-shadow:0 24px 50px -20px rgba(0,0,0,.75);padding:6px;font:14px/1.4 "Inter Tight","Segoe UI Variable Text","Segoe UI",system-ui,sans-serif}
      .h{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#8f8d96;font-weight:700;padding:6px 10px 4px}
      button{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border-radius:9px;cursor:pointer}
      button:hover,button:focus{background:#24242a}
      .k{width:26px;height:26px;border-radius:8px;background:#ff4d2e;color:#1c0904;display:grid;place-items:center;flex:none}
      .u{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
      .d{color:#8f8d96;letter-spacing:2px;font-size:12px}
      .f{border-top:1px solid #25252b;margin-top:4px;padding-top:4px}
      .f button{color:#8f8d96;font-size:13px}
      svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
    </style><div class="m" role="listbox"><div class="h">${T.head}</div></div>`;
    const m = root.querySelector('.m');
    const key = '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/></svg>';
    data.items.forEach((it) => {
      const b = document.createElement('button');
      b.innerHTML = `<span class="k">${key}</span><span class="u"></span><span class="d">••••••</span>`;
      b.querySelector('.u').textContent = it.username || T.nouser;
      b.addEventListener('mousedown', (e) => { e.preventDefault(); close(); fill(it.id, target); });
      m.appendChild(b);
    });
    const f = document.createElement('div');
    f.className = 'f';
    f.innerHTML = `<button>${key}<span></span></button>`;
    f.querySelector('span').textContent = T.manage;
    f.firstChild.addEventListener('mousedown', (e) => { e.preventDefault(); close(); ipcRenderer.send('pw:manage'); });
    m.appendChild(f);
    document.documentElement.appendChild(host);
  }
  document.addEventListener('focusin', async (e) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || t.value) return;
    const relevant = t.type === 'password' || (isUserInput(t) && (looksUser(t) || pwFields(t.form || document).length > 0));
    if (!relevant) return;
    clearTimeout(hideT);
    const data = await ipcRenderer.invoke('pw:usernames').catch(() => null);
    if (!data || !data.items || !data.items.length || document.activeElement !== t) return;
    show(t, data);
  }, true);
  document.addEventListener('focusout', () => { clearTimeout(hideT); hideT = setTimeout(close, 150); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); }, true);
  document.addEventListener('input', () => close(), true);
  window.addEventListener('scroll', close, true);
  window.addEventListener('resize', close);
})();
