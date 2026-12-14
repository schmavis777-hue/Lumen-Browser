'use strict';
// Automatischer Selbsttest der Erweiterungen und des Werbeblockers.
// Läuft nur mit der Umgebungsvariable LUMEN_SELFTEST=<Ergebnisdatei> (GitHub Actions: desktop-selftest.yml).
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, BrowserWindow, webContents: WC } = require('electron');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 250) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (_) { /* weiter */ }
    await sleep(step);
  }
  return last;
}

// Test-Erweiterung (MV3): ruft die Chrome-Schnittstellen auf und meldet die Ergebnisse an den Test-Server
function writeFixture(dir, port) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    manifest_version: 3, name: 'Lumen Selftest', version: '1.0',
    permissions: ['tabs', 'storage', 'contextMenus', 'scripting', 'cookies', 'webNavigation', 'downloads', 'webRequest', 'offscreen', 'declarativeNetRequest', 'sidePanel'],
    host_permissions: ['<all_urls>'],
    background: { service_worker: 'bg.js' },
    action: { default_title: 'Selftest', default_popup: 'popup.html' },
    content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['cs.js'], run_at: 'document_end' }]
  }));
  fs.writeFileSync(path.join(dir, 'popup.html'), '<!doctype html><body style="width:200px;height:80px">Popup <script src="popup.js"></script></body>');
  fs.writeFileSync(path.join(dir, 'popup.js'), `fetch('http://127.0.0.1:${port}/report?k=popup&v=1');
fetch('http://127.0.0.1:${port}/report?k=diagPage&v=' + encodeURIComponent(JSON.stringify({ windows: typeof chrome.windows, tabsCreate: typeof chrome.tabs.create, contextMenus: typeof chrome.contextMenus, keys: Object.keys(chrome) })));`);
  fs.writeFileSync(path.join(dir, 'offscreen.html'), '<!doctype html><script src="offscreen.js"></script>');
  fs.writeFileSync(path.join(dir, 'offscreen.js'), `chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m && m.to === 'offscreen' && m.ping) { reply({ pong: true, dom: typeof DOMParser }); }
  if (m && m.to === 'offscreen' && m.dnr) {
    (async () => {
      const echo = await (await fetch('http://127.0.0.1:${port}/echo-headers')).json();
      let blocked = false;
      try { await fetch('http://127.0.0.1:${port}/blocked-by-rule'); } catch (_) { blocked = true; }
      reply({ header: echo['x-lumen-test'] || null, blocked });
    })();
    return true;
  }
});`);
  fs.writeFileSync(path.join(dir, 'cs.js'), `document.documentElement.dataset.lumenCs = '1';`);
  fs.writeFileSync(path.join(dir, 'bg.js'), `
fetch('http://127.0.0.1:${port}/report?k=diagWorker&v=' + encodeURIComponent(JSON.stringify({ windows: typeof chrome.windows, tabsCreate: typeof chrome.tabs.create, contextMenus: typeof chrome.contextMenus, electron: typeof globalThis.electron, keys: Object.keys(chrome) })));
const R = (k, v) => fetch('http://127.0.0.1:${port}/report?k=' + k + '&v=' + encodeURIComponent(JSON.stringify(v))).catch(() => {});
chrome.webRequest.onHeadersReceived.addListener((d) => {
  if (!d.url.includes('/wr-probe')) return;
  const ct = (d.responseHeaders || []).find((h) => /content-type/i.test(h.name));
  R('webRequest', { ok: true, v: { type: d.type, tabId: d.tabId, contentType: ct && ct.value, status: d.statusCode } });
}, { urls: ['*://*/*'] }, ['responseHeaders']);
chrome.webRequest.onCompleted.addListener((d) => { if (d.url.includes('/wr-probe')) R('webRequestCompleted', { ok: true }); }, { urls: ['<all_urls>'], types: ['main_frame'] });
async function t(k, fn) { try { R(k, { ok: true, v: await fn() }); } catch (e) { R(k, { ok: false, e: String(e && e.message || e) }); } }
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'lumen-test', title: 'Lumen Selftest', contexts: ['page'] }, () => R('contextMenus', { ok: !chrome.runtime.lastError, e: chrome.runtime.lastError && chrome.runtime.lastError.message }));
});
chrome.runtime.onMessage.addListener((m) => {
  if (m !== 'run') return;
  (async () => {
    await t('storage', async () => { await chrome.storage.local.set({ a: 1 }); return (await chrome.storage.local.get('a')).a === 1; });
    await t('tabsQuery', async () => (await chrome.tabs.query({})).map((x) => x.url));
    await t('activeTab', async () => (await chrome.tabs.query({ active: true, currentWindow: true })).map((x) => x.url));
    await t('windows', async () => (await chrome.windows.getAll()).length);
    await t('badge', async () => { await chrome.action.setBadgeText({ text: '7' }); return await chrome.action.getBadgeText({}); });
    await t('tabsCreate', async () => { const tab = await chrome.tabs.create({ url: 'http://127.0.0.1:${port}/created' }); return { id: tab.id, url: tab.url || tab.pendingUrl }; });
    await t('scripting', async () => {
      const tab = (await chrome.tabs.query({})).find((x) => String(x.url).includes('/page'));
      const r = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => document.title });
      return r[0].result;
    });
    await t('cookies', async () => (await chrome.cookies.getAll({ url: 'http://127.0.0.1:${port}/' })).length >= 0);
    await t('offscreen', async () => {
      await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: [chrome.offscreen.Reason.DOM_PARSER], justification: 'Test' });
      const has = await chrome.offscreen.hasDocument();
      const ctx = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
      const pong = await chrome.runtime.sendMessage({ to: 'offscreen', ping: 1 });
      return { has, contexts: ctx.length, pong };
    });
    await t('dnr', async () => {
      // Regeln greifen bei Anfragen aus Seiten und Erweiterungsseiten (hier: das Offscreen-Dokument)
      await chrome.declarativeNetRequest.updateSessionRules({ addRules: [
        { id: 1, priority: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'X-Lumen-Test', operation: 'set', value: 'ok' }] }, condition: { urlFilter: '/echo-headers', resourceTypes: ['xmlhttprequest', 'other'] } },
        { id: 2, priority: 1, action: { type: 'block' }, condition: { urlFilter: '/blocked-by-rule', resourceTypes: ['xmlhttprequest', 'other'] } }
      ] });
      // Regeln wirken auf Anfragen von Webseiten: die Testseite selbst fragt an
      const tab = (await chrome.tabs.query({})).find((x) => String(x.url).includes('/page'));
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: async (base) => {
        const echo = await (await fetch(base + '/echo-headers')).json();
        let blocked = false;
        try { await fetch(base + '/blocked-by-rule'); } catch (_) { blocked = true; }
        return { header: echo['x-lumen-test'] || null, blocked };
      }, args: ['http://127.0.0.1:${port}'] });
      const r = res && res.result;
      const rules = await chrome.declarativeNetRequest.getSessionRules();
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [1, 2] });
      await chrome.offscreen.closeDocument();
      return { header: r && r.header, blocked: r && r.blocked, rules: rules.length };
    });
    await t('sidePanel', async () => { await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }); return (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick === false; });
    await t('downloads', async () => {
      R('dlDiag', { override: typeof chrome.downloads.onChanged._emit, dl: String(chrome.downloads.download).slice(0, 60) });
      const id = await chrome.downloads.download({ url: 'http://127.0.0.1:${port}/file.txt', filename: 'lumen-selftest/test.txt', conflictAction: 'overwrite' });
      const done = await new Promise((res) => {
        const to = setTimeout(() => res('timeout'), 8000);
        chrome.downloads.onChanged.addListener((d) => { if (d.id === id && d.state && d.state.current !== 'in_progress') { clearTimeout(to); res(d.state.current); } });
      });
      const [it] = await chrome.downloads.search({ id });
      return { id, done, filename: it && it.filename, bytes: it && it.bytesReceived };
    });
    R('done', true);
  })();
});
`);
}

async function run({ getWin, browseSes, ext, adblock, startTimes, extReady, media }) {
  const out = process.env.LUMEN_SELFTEST;
  const res = {};
  const reports = {};
  const ok = (k, v, info) => { res[k] = { ok: !!v, info: info === undefined ? null : info }; console.log(`[selftest] ${v ? 'OK  ' : 'FAIL'} ${k}`, info === undefined ? '' : JSON.stringify(info).slice(0, 300)); };

  const server = http.createServer((req, rs) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/report') {
      let v = u.searchParams.get('v');
      try { v = JSON.parse(v); } catch (_) { /* Text */ }
      reports[u.searchParams.get('k')] = v;
      rs.writeHead(200, { 'access-control-allow-origin': '*' }); rs.end('ok'); return;
    }
    if (u.pathname === '/echo-headers') { rs.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); rs.end(JSON.stringify(req.headers)); return; }
    if (u.pathname === '/blocked-by-rule') { rs.writeHead(200, { 'access-control-allow-origin': '*' }); rs.end('nicht blockiert'); return; }
    if (u.pathname === '/file.txt') { rs.writeHead(200, { 'content-type': 'text/plain', 'content-disposition': 'attachment; filename="file.txt"' }); rs.end('Lumen Download-Test'); return; }
    if (u.pathname === '/clip.mp4') {
      const size = 2 * 1024 * 1024;
      rs.writeHead(200, { 'content-type': 'video/mp4', 'content-length': size, 'accept-ranges': 'bytes' });
      rs.end(Buffer.alloc(size)); return;
    }
    const HLS_DIR = process.env.LUMEN_TEST_HLS_DIR;
    if (HLS_DIR && u.pathname.startsWith('/real/')) {
      const f = path.join(HLS_DIR, path.basename(u.pathname));
      if (!fs.existsSync(f)) { rs.writeHead(404); rs.end(); return; }
      const ct = f.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : f.endsWith('.ts') ? 'video/mp2t' : 'application/octet-stream';
      rs.writeHead(200, { 'content-type': ct }); rs.end(fs.readFileSync(f)); return;
    }
    if (u.pathname === '/real-page' || u.pathname === '/real-enc-page') {
      const pl = u.pathname === '/real-page' ? '/real/master.m3u8' : '/real/enc.m3u8';
      rs.writeHead(200, { 'content-type': 'text/html' });
      rs.end(`<!doctype html><title>${u.pathname === '/real-page' ? 'Echter Stream' : 'Verschluesselter Stream'}</title><video id="v" muted></video>
        <script>fetch('${pl}').then((r) => r.text()).then(() => { document.body.dataset.ok = 1; });</script>`);
      return;
    }
    if (u.pathname === '/hls/master.m3u8') {
      rs.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
      rs.end('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720\n720p.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\n360p.m3u8\n'); return;
    }
    if (/^\/hls\/\d+p\.m3u8$/.test(u.pathname)) {
      rs.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
      let pl = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:10\n#EXT-X-MEDIA-SEQUENCE:0\n';
      for (let i = 0; i < 6; i++) pl += `#EXTINF:10.0,\nseg${i}.ts\n`;
      rs.end(pl + '#EXT-X-ENDLIST\n'); return;
    }
    if (/^\/hls\/seg\d+\.ts$/.test(u.pathname)) { rs.writeHead(200, { 'content-type': 'video/mp2t' }); rs.end(Buffer.alloc(188 * 400, 0x47)); return; }
    if (u.pathname === '/hls-page') {
      rs.writeHead(200, { 'content-type': 'text/html' });
      // wie hls.js: Playlists per fetch, Segmente per fetch, im Player nur blob:
      rs.end(`<!doctype html><title>Stream-Test</title><h1>Stream</h1><video id="v" controls muted width="480"></video>
        <script>(async () => { const m = await (await fetch('/hls/master.m3u8')).text(); const v = await (await fetch('/hls/720p.m3u8')).text();
        await fetch('/hls/seg0.ts'); await fetch('/hls/seg1.ts'); document.title = 'Stream-Test geladen'; })();</script>`);
      return;
    }
    if (u.pathname === '/video') {
      rs.writeHead(200, { 'content-type': 'text/html' });
      // wie echte Video-Seiten: das Video kommt per Skript, im Player steht nur eine blob:-Adresse
      rs.end(`<!doctype html><title>Video-Test</title><h1>Video</h1><video id="v" controls muted width="480"></video>
        <script>fetch('/clip.mp4').then((r) => r.blob()).then((b) => { v.src = URL.createObjectURL(b); }).catch(() => {});</script>`);
      return;
    }
    if (u.pathname === '/ads') {
      rs.writeHead(200, { 'content-type': 'text/html' });
      rs.end(`<!doctype html><title>Ads</title><h1>Werbung</h1>
        <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script>
        <script src="https://www.googletagmanager.com/gtag/js?id=G-TEST123"></script>
        <img src="https://www.google-analytics.com/collect?v=1&tid=UA-1-1">
        <div class="adsbygoogle" style="display:block;height:50px">ad</div>
        <div class="ad-banner" style="height:50px">ad</div><div id="ad-banner" style="height:50px">ad</div>
        <div class="banner-ad" style="height:50px">ad</div><div class="sponsored-ad" style="height:50px">ad</div>
        <div class="advertisement" style="height:50px">ad</div><div id="google_ads_frame" style="height:50px">ad</div>`);
      return;
    }
    rs.writeHead(200, { 'content-type': 'text/html' });
    rs.end(`<!doctype html><title>Selftest ${u.pathname}</title><p>Lumen</p>`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  const finish = (code) => {
    const failed = Object.entries(res).filter(([, v]) => !v.ok).map(([k]) => k);
    const summary = { passed: Object.keys(res).length - failed.length, failed, results: res, reports, electron: process.versions.electron };
    try { fs.writeFileSync(out, JSON.stringify(summary, null, 2)); } catch (e) { console.error(e); }
    console.log('[selftest] SUMMARY', JSON.stringify({ passed: summary.passed, failed }));
    server.close();
    app.exit(code === undefined ? (failed.length ? 1 : 0) : code);
  };
  setTimeout(() => { ok('timeout', false, 'Gesamtzeit überschritten'); finish(1); }, 380000);

  try {
    const diag = {};
    try { diag.preloads = browseSes.getPreloadScripts().map((p) => ({ type: p.type, file: p.filePath, exists: fs.existsSync(p.filePath) })); } catch (e) { diag.preloads = String(e); }
    try {
      const main = require.resolve('electron-chrome-extensions');
      let d = path.dirname(main); while (d.length > 3 && !fs.existsSync(path.join(d, 'package.json'))) d = path.dirname(d);
      diag.ecxVersion = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).version;
    } catch (e) { diag.ecxVersion = String(e); }
    const swLog = [];
    browseSes.serviceWorkers.on('console-message', (_e, m) => { swLog.push(`${m.level || ''} ${m.message} @${m.sourceUrl || ''}:${m.lineNumber || ''}`); });
    res.diag = { ok: true, info: diag };
    console.log('[selftest] diag', JSON.stringify(diag));
    const win = await until(() => getWin(), 20000);
    if (extReady) await extReady;
    await until(() => startTimes && startTimes.window, 15000);
    const st = startTimes || {};
    const rel = (k) => (st[k] ? st[k] - st.process : null);
    const startup = { appReady: rel('ready'), windowVisible: rel('window'), extensionsLoaded: rel('extensions'), extensions: browseSes.extensions.getAllExtensions().length };
    console.log('[selftest] startup-ms', JSON.stringify(startup));
    ok('startup.windowBeforeExtensions', startup.windowVisible !== null, startup);
    await until(() => !win.webContents.isLoading(), 20000);
    await sleep(1500);
    const ui = (js) => win.webContents.executeJavaScript(js);

    // 1) Test-Erweiterung laden
    const dir = path.join(os.tmpdir(), 'lumen-selftest-ext'); // fester Pfad → gleiche ID nach dem Neustart
    if (process.env.LUMEN_SELFTEST_PHASE === 'sites') {
      // Echte Websites laden (mit den installierten Erweiterungen) und die Zeit messen
      const sites = ['https://www.wikipedia.org/', 'https://github.com/', 'https://www.srf.ch/', 'https://www.20min.ch/', 'https://www.youtube.com/', 'https://duckduckgo.com/?q=lumen+browser'];
      console.log('[selftest] extensions', JSON.stringify(browseSes.extensions.getAllExtensions().map((e) => e.name)));
      const times = {};
      for (const url of sites) {
        const t0 = Date.now();
        const before = new Set(WC.getAllWebContents().map((w) => w.id)); // nur den neu geöffneten Tab messen
        win.webContents.send('tab:open', { url, active: true });
        const host = new URL(url).hostname.replace(/^www\./, '');
        const wc = await until(() => WC.getAllWebContents().find((w) => !before.has(w.id) && w.session === browseSes && w.getType() === 'webview' && w.getURL().includes(host)), 15000);
        let fail = null;
        if (wc) {
          wc.once('did-fail-load', (_e, code, desc, u, main) => { if (main) fail = `${code} ${desc}`; });
          await until(() => !wc.isLoading() || fail, 45000);
        }
        const ms = Date.now() - t0;
        const lim = (p, ms, v) => Promise.race([p.catch(() => v), sleep(ms).then(() => 'HÄNGT')]);
        const title = wc ? await lim(wc.executeJavaScript('document.title'), 8000, null) : null;
        const textLen = wc ? await lim(wc.executeJavaScript('document.body ? document.body.innerText.length : 0'), 8000, 0) : 0;
        console.log('[selftest] site-status', host, JSON.stringify({ ms: Date.now() - t0, loading: wc && wc.isLoading(), crashed: wc && wc.isCrashed(), url: wc && wc.getURL(), title, textLen }));
        await sleep(1200);
        if (!wc) { times[host] = { ms, fail: 'kein Tab' }; ok('site.' + host, false, times[host]); continue; }
        // Wird die Seite wirklich gezeichnet? Anteil nicht-weisser Pixel im Bildschirmfoto
        let painted = null;
        try {
          const img = await lim(wc.capturePage(), 10000, null);
          if (!img || img === 'HÄNGT') throw new Error('capturePage ' + img);
          const bmp = img.toBitmap();
          let n = 0, tot = 0;
          for (let i = 0; i < bmp.length; i += 4 * 97) { tot++; if (bmp[i] < 235 || bmp[i + 1] < 235 || bmp[i + 2] < 235) n++; }
          painted = { size: img.getSize(), nonWhite: Math.round((n / Math.max(1, tot)) * 1000) / 10 };
        } catch (e) { painted = String(e); }
        times[host] = { ms, title, textLen, fail, loading: wc ? wc.isLoading() : null, painted };
        ok('site.' + host, !!wc && !fail && (textLen > 50 || host === 'youtube.com') && !wc.isLoading() && painted && painted.nonWhite > 2, times[host]);
      }
      return finish();
    }
    if (process.env.LUMEN_SELFTEST_PHASE === '3') {
      // Wie auf einem PC mit Antivirus-Webschutz / Firmen-Proxy: alle HTTPS-Verbindungen laufen über einen
      // Proxy mit eigenem Zertifikat, dem nur das System (Chromium) vertraut, Node.js aber nicht.
      let controlErr = null;
      try { await ext.nodeFetch('https://clients2.google.com/service/update2/crx'); } catch (e) { controlErr = String(e && e.cause ? (e.cause.code || e.cause.message) : e); }
      ok('proxy.nodeFetchFailsLikeOnUserPc', !!controlErr, controlErr);
      const before = ext.fetchStats();
      const tr = await ext.installFromStore('aapbdbdomjkkjkaonfhkkikfgjllcleb').catch((e) => ({ error: String(e && e.message || e) }));
      ok('proxy.storeInstall', tr && tr.id, tr && (tr.error || tr.name));
      ok('proxy.viaBrowserNetwork', ext.fetchStats() > before, ext.fetchStats() - before);
      return finish();
    }
    if (process.env.LUMEN_SELFTEST_PHASE === '2') {
      // Neustart-Prüfung: alles muss von selbst wieder da sein
      writeFixture(dir, port); // neuer Port des Test-Servers
      const loaded = browseSes.extensions.getAllExtensions();
      const me = loaded.find((e) => e.name === 'Lumen Selftest');
      ok('restart.unpackedLoaded', !!me, loaded.map((e) => e.name));
      ok('restart.storeLoaded', loaded.some((e) => /dark/i.test(e.name)));
      if (me) await browseSes.serviceWorkers.startWorkerForScope(me.url).catch(() => {});
      win.webContents.send('tab:open', { url: base + '/page', active: true });
      const pg = await until(() => WC.getAllWebContents().find((w) => w.session === browseSes && w.getURL().startsWith(base + '/page') && !w.isLoading()), 20000);
      const items = await until(() => {
        const it = pg ? ext.contextItems(pg, { x: 1, y: 1, pageURL: pg.getURL(), frameURL: '', linkURL: '', srcURL: '', mediaType: 'none', isEditable: false, selectionText: '', editFlags: {}, frame: pg.mainFrame }) : [];
        return it.length ? it : null;
      }, 15000) || [];
      ok('restart.contextMenuRestored', items.some((i) => /Lumen Selftest/.test(i.label)), items.map((i) => i.label));
      await sleep(1500);
      ok('restart.noSecondInstall', !reports.contextMenus, reports.contextMenus || null);
      ok('restart.adblockFromCache', await until(() => adblock.state().status === 'ready', 15000));
      return finish();
    }
    diag.swStatus = [];
    writeFixture(dir, port);
    const x = await ext.loadUnpacked(dir).catch((e) => ({ error: String(e) }));
    ok('loadUnpacked', x && x.id, x);
    const id = x && x.id;

    // 2) Toolbar-Knopf der Erweiterung erscheint
    const actions = await until(() => ui(`(() => { const l = document.querySelector('#extActions'); return l && l.shadowRoot ? l.shadowRoot.querySelectorAll('.action').length : 0 })()`), 15000);
    ok('toolbarButton', actions > 0, actions);

    // 3) Tab öffnen und Content-Script prüfen
    ui(`window.__lt = 1`);
    win.webContents.send('tab:open', { url: base + '/page', active: true });
    const wc = await until(() => WC.getAllWebContents().find((w) => w.session === browseSes && w.getType() === 'webview' && w.getURL().startsWith(base + '/page') && !w.isLoading()), 20000);
    ok('tabOpened', !!wc);
    if (wc) {
      const cs = await until(() => wc.executeJavaScript('document.documentElement.dataset.lumenCs'), 8000);
      ok('contentScript', cs === '1', cs);
    }

    // 4) Chrome-Schnittstellen aus dem Hintergrund (Service Worker)
    await until(() => reports.contextMenus, 8000);
    const page = wc;
    if (page && id) {
      // Nachricht von der Seite an den Hintergrund (wie ein echtes Content-Script)
      await page.executeJavaScript('1');
      const sw = await until(async () => {
        const all = browseSes.serviceWorkers.getAllRunning();
        return Object.values(all).find((w) => String(w.scope).includes(id));
      }, 10000);
      ok('serviceWorker', !!sw);
      // Auslösen per Popup-freiem Weg: Content-Script-Kontext ist isoliert, deshalb über eine Erweiterungsseite
      win.webContents.send('tab:open', { url: `chrome-extension://${id}/popup.html`, active: false });
      const extPage = await until(() => WC.getAllWebContents().find((w) => w.getURL().startsWith(`chrome-extension://${id}/popup.html`) && !w.isLoading()), 15000);
      if (extPage) await extPage.executeJavaScript(`chrome.runtime.sendMessage('run')`).catch((e) => console.error(e));
      await until(() => reports.done, 60000);
      console.log('[selftest] dlDiag', JSON.stringify(reports.dlDiag || null));
      // Seiten-Tab wieder aktivieren war nicht nötig: activeTab misst den aktiven Tab zum Zeitpunkt der Abfrage
    }
    console.log('[selftest] diagWorker', JSON.stringify(reports.diagWorker || null));
    console.log('[selftest] diagPage', JSON.stringify(reports.diagPage || null));
    console.log('[selftest] swLog', JSON.stringify(swLog.slice(0, 30)));
    console.log('[selftest] diag2', JSON.stringify(diag));
    win.webContents.send('tab:open', { url: base + '/wr-probe', active: true });
    await until(() => reports.webRequest && reports.webRequestCompleted, 10000);
    const rep = (k) => reports[k] || { ok: false, e: 'keine Meldung' };
    ok('api.webRequest', rep('webRequest').ok && rep('webRequest').v.type === 'main_frame' && /text\/html/.test(rep('webRequest').v.contentType || '') && rep('webRequest').v.tabId > 0, rep('webRequest'));
    ok('api.webRequest.filter', rep('webRequestCompleted').ok, rep('webRequestCompleted'));
    ok('api.contextMenus', rep('contextMenus').ok, rep('contextMenus'));
    ok('api.storage', rep('storage').ok && rep('storage').v === true, rep('storage'));
    ok('api.tabs.query', rep('tabsQuery').ok && (rep('tabsQuery').v || []).some((u) => String(u).includes('/page')), rep('tabsQuery'));
    ok('api.windows', rep('windows').ok && rep('windows').v >= 1, rep('windows'));
    ok('api.action.badge', rep('badge').ok && rep('badge').v === '7', rep('badge'));
    ok('api.tabs.create', rep('tabsCreate').ok, rep('tabsCreate'));
    ok('api.scripting', rep('scripting').ok && /Selftest/.test(rep('scripting').v || ''), rep('scripting'));
    ok('api.cookies', rep('cookies').ok, rep('cookies'));
    ok('api.offscreen', rep('offscreen').ok && rep('offscreen').v.has === true && rep('offscreen').v.contexts === 1 && rep('offscreen').v.pong && rep('offscreen').v.pong.pong === true, rep('offscreen'));
    ok('api.declarativeNetRequest', rep('dnr').ok && rep('dnr').v.header === 'ok' && rep('dnr').v.blocked === true && rep('dnr').v.rules === 2, rep('dnr'));
    ok('api.sidePanel', rep('sidePanel').ok && rep('sidePanel').v === true, rep('sidePanel'));
    ok('api.downloads', rep('downloads').ok && rep('downloads').v && rep('downloads').v.done === 'complete' && fs.existsSync(rep('downloads').v.filename || '/nix'), rep('downloads'));
    const createdInUi = await until(() => ui(`[...document.querySelectorAll('.tab')].some((t) => /created/.test(t.textContent))`), 8000);
    ok('tabsCreateShowsInLumen', !!createdInUi);

    // 5) Kontextmenü-Eintrag der Erweiterung
    if (page) {
      const items = ext.contextItems(page, { x: 1, y: 1, pageURL: page.getURL(), frameURL: '', linkURL: '', srcURL: '', mediaType: 'none', isEditable: false, selectionText: '', editFlags: {}, frame: page.mainFrame });
      ok('contextMenuItem', items.some((i) => /Lumen Selftest/.test(i.label)), items.map((i) => i.label));
    }

    // 6) Popup per Klick auf den Toolbar-Knopf
    delete reports.popup; // die Erweiterungsseite oben hat schon einmal gemeldet
    const before = BrowserWindow.getAllWindows().length;
    await ui(`(() => { const l = document.querySelector('#extActions'); const b = l.shadowRoot.querySelector('.action'); b.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })); })()`).catch(() => {});
    const popupOpened = await until(() => BrowserWindow.getAllWindows().length > before || reports.popup, 10000);
    ok('popup', !!popupOpened, { windows: BrowserWindow.getAllWindows().length, report: reports.popup || null });

    // 7) Chrome Web Store: Store-Schnittstelle auf der Store-Seite vorhanden
    win.webContents.send('tab:open', { url: 'https://chromewebstore.google.com/detail/dark-reader/eimadpbcbfnmbkopoojfekhnkhdbieeh', active: true });
    const store = await until(() => WC.getAllWebContents().find((w) => w.session === browseSes && w.getURL().startsWith('https://chromewebstore.google.com/') && !w.isLoading()), 30000);
    if (store) {
      const api = await until(() => store.executeJavaScript('typeof chrome !== "undefined" && typeof chrome.webstorePrivate === "object" && typeof chrome.webstorePrivate.beginInstallWithManifest3 === "function"'), 15000);
      ok('webStoreApi', !!api);
    } else ok('webStoreApi', false, 'Store-Seite nicht geladen');

    // 8) Installation aus dem Store (Dark Reader)
    const dr = await ext.installFromStore('eimadpbcbfnmbkopoojfekhnkhdbieeh').catch((e) => ({ error: String(e && e.message || e) }));
    ok('storeInstall', dr && dr.id, dr && (dr.error || dr.name));
    ok('storeDownloadViaBrowserNetwork', ext.fetchStats() > 0, ext.fetchStats());
    const loaded = browseSes.extensions.getAllExtensions().map((e) => e.name);
    ok('storeLoaded', loaded.some((n) => /dark/i.test(n)), loaded);

    // 8b) Video DownloadHelper: erkennt es ein Video?
    const vdhId = 'lmjnegcaeklhafolokijcfjliaokphfk';
    const vdhLog = [];
    browseSes.serviceWorkers.on('console-message', (_e, m) => { if (String(m.sourceUrl || '').includes(vdhId)) vdhLog.push(`${m.level} ${String(m.message).slice(0, 300)}`); });
    app.on('web-contents-created', (_e, w) => { w.on('console-message', (ev) => { const m = ev.message || ''; const src = ev.sourceId || ''; if (String(src).includes(vdhId) || String(w.getURL()).includes(vdhId)) vdhLog.push(`page ${ev.level} ${String(m).slice(0, 300)}`); }); });
    const vdh = await ext.installFromStore(vdhId).catch((e) => ({ error: String(e && e.message || e) }));
    ok('vdh.install', vdh && vdh.id, vdh && (vdh.error || `${vdh.name} ${vdh.version} MV${vdh.mv}`));
    if (vdh && vdh.id) {
      await sleep(4000);
      try {
        const e = browseSes.extensions.getExtension(vdhId);
        const m = e.manifest;
        const snippets = [];
        const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.m?js$/.test(f.name)) { const t = fs.readFileSync(p, 'utf8'); let i = t.indexOf('onFocusChanged'); while (i >= 0 && snippets.length < 4) { snippets.push(path.relative(e.path, p) + ': ' + t.slice(Math.max(0, i - 160), i + 40).replace(/\s+/g, ' ')); i = t.indexOf('onFocusChanged', i + 1); } } } };
        walk(e.path);
        console.log('[selftest] vdh manifest', JSON.stringify({ background: m.background, permissions: m.permissions, host: m.host_permissions, minChrome: m.minimum_chrome_version }));
        console.log('[selftest] vdh snippets', JSON.stringify(snippets));
        const usage = {};
        const scan = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) scan(p); else if (/\.m?js$/.test(f.name)) { const t = fs.readFileSync(p, 'utf8'); for (const re of [/\.offscreen\.(\w+)/g, /\.sidePanel\.(\w+)/g, /\.declarativeNetRequest\.(\w+)/g, /\.runtime\.(getContexts|connectNative|sendNativeMessage)/g, /\.downloads\.(\w+)/g]) { let m; while ((m = re.exec(t))) { const k = path.relative(e.path, p) + ' ' + m[0]; usage[k] = (usage[k] || 0) + 1; } } } } };
        scan(e.path);
        console.log('[selftest] vdh usage', JSON.stringify(usage));
        console.log('[selftest] vdh lifecycle', JSON.stringify(require('./store').data.extState[vdhId] || null));
      } catch (err) { console.log('[selftest] vdh diag error', String(err)); }
      const videoUrl = `http://video.lumen-test.com:${port}/video`;
      win.webContents.send('tab:open', { url: videoUrl, active: true });
      await until(() => WC.getAllWebContents().find((w) => w.session === browseSes && w.getURL().startsWith(videoUrl) && !w.isLoading()), 20000);
      const badge = await until(() => ui(`(() => {
        const l = document.querySelector('#extActions'); if (!l || !l.shadowRoot) return null;
        const a = [...l.shadowRoot.querySelectorAll('.action')].find((x) => x.id === '${vdhId}' || /download ?helper/i.test(x.title || ''));
        if (!a) return null; const b = a.shadowRoot ? a.shadowRoot.querySelector('.badge') : a.querySelector('.badge');
        return b && b.textContent ? b.textContent : null; })()`), 20000);
      ok('vdh.detectsVideo', !!badge, { badge, log: vdhLog.slice(-15) });
      const menuOf = (w) => ext.contextItems(w, { x: 1, y: 1, pageURL: w.getURL(), frameURL: '', linkURL: '', srcURL: '', mediaType: 'none', isEditable: false, selectionText: '', editFlags: {}, frame: w.mainFrame });
      const flat = (items) => items.flatMap((i) => [i.label].concat(i.submenu ? flat(i.submenu.items) : []));
      const vpage = WC.getAllWebContents().find((w) => w.session === browseSes && w.getURL().startsWith(videoUrl));
      console.log('[selftest] vdh menu (mp4-Seite)', JSON.stringify(vpage ? flat(menuOf(vpage)) : null));
      // HLS-Stream wie auf echten Video-Seiten
      vdhLog.length = 0;
      const hlsUrl = `http://stream.lumen-test.com:${port}/hls-page`;
      win.webContents.send('tab:open', { url: hlsUrl, active: true });
      const hp = await until(() => WC.getAllWebContents().find((w) => w.session === browseSes && w.getURL().startsWith(hlsUrl) && !w.isLoading()), 20000);
      await sleep(6000);
      const hmenu = hp ? flat(menuOf(hp)) : [];
      const hbadge = await ui(`(() => { const l = document.querySelector('#extActions'); const a = [...l.shadowRoot.querySelectorAll('.action')].find((x) => x.id === '${vdhId}'); const b = a && a.querySelector('.badge'); return b ? b.textContent : null; })()`).catch(() => null);
      console.log('[selftest] vdh HLS (Info)', JSON.stringify({ badge: hbadge, menu: hmenu }));
      console.log('[selftest] vdh log (HLS)', JSON.stringify(vdhLog.slice(0, 40)));
      // Was zeigt das Popup von Video DownloadHelper für diesen Tab?
      const popupText = async () => {
        const before = new Set(BrowserWindow.getAllWindows().map((w) => w.id));
        await ui(`(() => { const l = document.querySelector('#extActions'); const a = [...l.shadowRoot.querySelectorAll('.action')].find((x) => x.id === '${vdhId}'); a && a.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 })); })()`).catch(() => {});
        const pw = await until(() => BrowserWindow.getAllWindows().find((w) => !before.has(w.id) && w.webContents.getURL().includes(vdhId)), 10000);
        if (!pw) return null;
        await sleep(4000);
        const txt = await pw.webContents.executeJavaScript(`(() => { const out = []; const walk = (n) => { if (!n) return; if (n.nodeType === 3) { const t = n.textContent.trim(); if (t) out.push(t); return; } if (n.nodeType === 1 && /^(STYLE|SCRIPT|TEMPLATE)$/.test(n.nodeName)) return; if (n.shadowRoot) walk(n.shadowRoot); for (const c of n.childNodes) walk(c); }; walk(document.body); return out.join(' | ').slice(0, 1500); })()`).catch((e) => 'Fehler ' + e);
        try { pw.close(); } catch (_) { /* egal */ }
        return txt;
      };
      console.log('[selftest] vdh popup (HLS)', JSON.stringify(await popupText()));
      if (vpage) { win.webContents.send('tab:open', { url: videoUrl, active: true }); await sleep(4000); console.log('[selftest] vdh popup (mp4)', JSON.stringify(await popupText())); }
      const titles = await ui(`[...document.querySelector('#extActions').shadowRoot.querySelectorAll('.action')].map((x) => (x.id || '') + ':' + (x.title || ''))`).catch(() => null);
      console.log('[selftest] vdh actions', JSON.stringify(titles));
    }

    // 8c) Eingebauter Video-Downloader
    {
      const dlDir = app.getPath('downloads');
      const waitFile = async (re, ms) => until(() => {
        let f = null;
        try { f = fs.readdirSync(dlDir).find((n) => re.test(n) && !n.endsWith('.part')); } catch (_) { /* weiter */ }
        return f ? path.join(dlDir, f) : null;
      }, ms);
      const openAndList = async (url, want) => {
        win.webContents.send('tab:open', { url, active: true });
        const w = await until(() => WC.getAllWebContents().find((x) => x.session === browseSes && x.getURL().startsWith(url) && !x.isLoading()), 20000);
        const l = w ? await until(() => { const r = media.list(w.id); return r.items.length && want(r) ? r : null; }, 15000) : null;
        return { w, l };
      };
      const probe = (f) => {
        try {
          const out = require('child_process').execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name:format=duration,format_name', '-of', 'json', f], { encoding: 'utf8' });
          const j = JSON.parse(out);
          return { streams: j.streams.map((x) => `${x.codec_type}:${x.codec_name}`), duration: Math.round(Number(j.format.duration) * 10) / 10, format: j.format.format_name };
        } catch (e) { return { error: String(e.message || e).slice(0, 200) }; }
      };
      // Direkte Videodatei (/video lädt clip.mp4 mit 2 MB)
      const vf = await openAndList(`http://video.lumen-test.com:${port}/video`, (r) => r.items.some((i) => i.kind === 'file'));
      const fileItem = vf.l && vf.l.items.find((i) => i.kind === 'file');
      ok('media.detectsFile', !!fileItem, vf.l);
      const btn = await until(() => ui(`(() => { const b = document.querySelector('#mediaBtn'); const r = b.getBoundingClientRect(); return b.classList.contains('has') && r.width > 0 && getComputedStyle(b).display !== 'none' ? document.querySelector('#mediaBadge').textContent : null; })()`), 8000);
      ok('media.buttonShowsCount', btn === '1', btn);
      if (fileItem) {
        await media.download(vf.w.id, fileItem.id, 0);
        const f = await waitFile(/^Video-Test.*\.mp4$/, 20000);
        ok('media.downloadsFile', f && fs.statSync(f).size === 2 * 1024 * 1024, f && fs.statSync(f).size);
      }
      // Testseite mit unechten Segmenten: Stream wird erkannt
      const hf = await openAndList(`http://stream.lumen-test.com:${port}/hls-page`, (r) => r.items.some((i) => i.kind === 'hls'));
      const hItem = hf.l && hf.l.items.find((i) => i.kind === 'hls');
      ok('media.detectsHlsMaster', !!hItem && hItem.variants.length === 2 && hItem.variants[0].height === 720 && hf.l.items.filter((i) => i.kind === 'hls').length === 1, hf.l);
      if (process.env.LUMEN_TEST_HLS_DIR) {
        // Echter Stream (ffmpeg): 720p herunterladen, muss eine MP4 mit Bild und Ton sein
        const rf = await openAndList(`http://real.lumen-test.com:${port}/real-page`, (r) => r.items.some((i) => i.kind === 'hls' && i.variants.length === 2));
        const rItem = rf.l && rf.l.items.find((i) => i.kind === 'hls');
        ok('media.realStreamDetected', !!rItem, rf.l);
        if (rItem) {
          await media.download(rf.w.id, rItem.id, 0);
          const f = await waitFile(/^Echter Stream 720p.*\.(mp4|ts)$/, 60000);
          const head = f ? fs.readFileSync(f).subarray(4, 8).toString() : null;
          const pr = f ? probe(f) : null;
          ok('media.realStreamMp4', !!f && f.endsWith('.mp4') && head === 'ftyp' && pr && (pr.streams || []).includes('video:h264') && (pr.streams || []).includes('audio:aac') && pr.duration >= 7 && pr.duration <= 9, { f, head, pr });
        }
        // AES-128-verschlüsselter Stream
        const ef = await openAndList(`http://enc.lumen-test.com:${port}/real-enc-page`, (r) => r.items.some((i) => i.kind === 'hls'));
        const eItem = ef.l && ef.l.items.find((i) => i.kind === 'hls');
        ok('media.encryptedDetected', !!eItem && !eItem.drm, ef.l);
        if (eItem) {
          await media.download(ef.w.id, eItem.id, 0);
          const f = await waitFile(/^Verschluesselter Stream.*\.(mp4|ts)$/, 60000);
          const pr = f ? probe(f) : null;
          ok('media.encryptedDecrypted', !!f && pr && (pr.streams || []).includes('video:h264') && pr.duration >= 7, { f, pr });
        }
      }
    }

    // 9) Werbeblocker
    const ready = await until(() => adblock.state().status === 'ready' || adblock.state().status === 'error', 90000);
    ok('adblockReady', adblock.state().status === 'ready', adblock.state());
    const adsUrl = `http://ads.lumen-test.com:${port}/ads`;
    win.webContents.send('tab:open', { url: adsUrl, active: true });
    const adPage = await until(() => WC.getAllWebContents().find((w) => w.session === browseSes && w.getURL().startsWith(adsUrl) && !w.isLoading()), 20000);
    await sleep(2500);
    const blocked = adPage ? adblock.count(adPage.id) : 0;
    ok('adblockBlocks', blocked > 0, blocked);
    if (adPage) {
      await sleep(1500);
      const hidden = await adPage.executeJavaScript(`[...document.querySelectorAll('body > div')].map((d) => (d.id ? '#' + d.id : '.' + d.className) + '=' + getComputedStyle(d).display)`).catch(() => null);
      ok('adblockCosmetic', Array.isArray(hidden) && hidden.some((x) => x.endsWith('=none')), { hidden, calls: adblock.state().cosmeticCalls });
    }
    void ready;
    finish();
  } catch (e) {
    ok('exception', false, String(e && e.stack || e));
    finish(1);
  }
}

module.exports = { run };
