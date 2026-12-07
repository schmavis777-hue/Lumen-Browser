'use strict';
// Läuft in jedem Webseiten-Tab vor der Seite, tut aber nur auf accounts.google.com etwas:
// Dort sieht die Seite einen aktuellen Firefox, passend zum Firefox-User-Agent, den der
// Hauptprozess für diese Domain schickt. So akzeptiert Google die Anmeldung.
// (Ersetzt das frühere Umschalten per setUserAgent, das Electron beim Zurückleiten abstürzen liess.)
const { contextBridge } = require('electron');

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
