'use strict';
(() => {
  const L = window.lumen;
  const YTP = window.LumenYTParse;
  const ENGINES = window.LUMEN_ENGINES;
  const NEWS = window.LumenNews;
  const I18N = window.LumenI18n;
  const LOC = () => I18N.locale();
  const PLAYER_URL = 'https://player.lumen.local/';
  const PART = 'persist:lumen';
  const PPART = 'persist:lumenplayer';

  // ---------- Helfer ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (n, cls = '') => `<svg class="i ${cls}"><use href="#i-${n}"/></svg>`;
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };
  const isHttp = (u) => /^https?:\/\//i.test(u || '');
  const isFile = (u) => /^file:/i.test(u || '');
  const fileURL = (p) => 'file:///' + String(p).replace(/\\/g, '/').replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:');
  const VIEWABLE = /\.(pdf|png|jpe?g|gif|webp|avif|svg|bmp|ico|mp4|webm|mkv|mov|mp3|wav|ogg|oga|opus|flac|m4a|aac|txt|md|json|xml|csv|log|html?)$/i;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const cleanErr = (e) => String((e && e.message) || e || 'Fehler').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const hashColor = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return `hsl(${Math.abs(h) % 360} 55% 45%)`; };
  const letterIco = (title, url) => `<span class="letter" style="--c:${hashColor(hostOf(url) || title)}">${esc(((title || hostOf(url) || '?').trim()[0] || '?').toUpperCase())}</span>`;
  const favImg = (src, title, url) => (isHttp(src) || /^data:image\//.test(src || '')
    ? `<img src="${esc(src)}" alt="" data-fallback="${esc(title || '')}" data-url="${esc(url || '')}">` : letterIco(title, url));
  // Kaputte Favicons durch Buchstaben ersetzen
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName === 'IMG' && img.dataset && 'fallback' in img.dataset) {
      img.outerHTML = letterIco(img.dataset.fallback, img.dataset.url);
    }
  }, true);

  // ---------- Zustand ----------
  const DEFAULTS = {
    engine: 'google', customEngine: { name: '', url: '' }, suggestions: true,
    lang: 'de', accent: '#ff4d2e', theme: 'dark', showBookmarksBar: true,
    restoreSession: true, autoLumen: false, offerPasswords: true, autofillPasswords: true,
    background: 'lumen', bgImage: '', showClock: true, showTiles: true, showNews: true,
    newsLayout: 'cards', newsPerFeed: 8, newsCat: 'Alle', feeds: null, hwAccel: true
  };
  let settings = { ...DEFAULTS };
  let bookmarks = [];
  let hist = [];
  const tabs = [];
  let activeId = null;
  let tabSeq = 0;
  const closedTabs = [];
  const downloads = new Map();
  let appFs = false;

  const getTab = (id) => tabs.find((t) => t.id === id);
  const activeTab = () => getTab(activeId);
  const saveSettings = debounce(() => L.set('settings', settings), 250);
  const saveBookmarks = () => L.set('bookmarks', bookmarks);

  // ---------- Suchmaschinen ----------
  function engine(key = settings.engine) {
    if (key === 'custom') {
      const c = settings.customEngine || {};
      const name = c.name || 'Eigene Suche';
      return { key: 'custom', name, url: /%s/.test(c.url || '') ? c.url : ENGINES.google.url, color: '#6b6a72', letter: name[0].toUpperCase(), domain: hostOf(c.url || '') };
    }
    const k = ENGINES[key] ? key : 'google';
    const e = { key: k, ...ENGINES[k] };
    if (k === 'wikipedia' && settings.lang === 'en') e.url = e.url.replace('//de.', '//en.');
    return e;
  }
  const engineList = () => Object.keys(ENGINES).map((k) => engine(k)).concat(settings.customEngine && /%s/.test(settings.customEngine.url || '') ? [engine('custom')] : []);
  const searchURL = (q, key) => engine(key).url.replace('%s', encodeURIComponent(q));
  const engIco = (e, big) => `<span class="eng-ico${big ? ' big' : ''}" style="--c:${e.color}"><b>${esc(e.letter)}</b>${e.domain ? `<img src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(e.domain)}&sz=64" alt="" onerror="this.remove()">` : ''}</span>`;
  function setEngine(k) {
    settings.engine = k;
    saveSettings();
    renderEngineChips();
    if (panelName === 'settings') renderPanel();
    toast(`Suche jetzt mit ${engine().name}`);
  }

  const preconnected = new Map();
  function preconnect(url) {
    let origin;
    try { origin = new URL(url).origin; } catch (_) { return; }
    if (!/^https?:/.test(origin)) return;
    const t = preconnected.get(origin) || 0;
    if (Date.now() - t < 15000) return;
    preconnected.set(origin, Date.now());
    L.preconnect(origin);
  }
  function resolveInput(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    if (/^lumen:\/\//i.test(s)) return s.toLowerCase();
    if (/^(https?|file|chrome-extension|about|data|view-source):/i.test(s)) return s;
    if (/^[A-Za-z]:[\\/]/.test(s) || /^\\\\/.test(s)) return fileURL(s.replace(/^"|"$/g, ''));
    const kw = /^(\S+)\s+(.+)$/.exec(s);
    if (kw) {
      const hit = Object.keys(ENGINES).find((k) => ENGINES[k].kw === kw[1].toLowerCase());
      if (hit) return searchURL(kw[2], hit);
    }
    if (/\s/.test(s)) return searchURL(s);
    if (/^localhost(:\d+)?([/?#].*)?$/i.test(s) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?([/?#].*)?$/.test(s)) return 'http://' + s;
    if (/^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(s)) return 'https://' + s;
    return searchURL(s);
  }

  // ---------- Einstellungen anwenden ----------
  function luminance(hex) {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
    if (!m) return 0.3;
    const ch = m.slice(1).map((x) => { const v = parseInt(x, 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }
  function hexA(hex, a) {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex) || [0, 'ff', '4d', '2e'];
    return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
  }
  function applySettings() {
    const root = document.documentElement;
    I18N.setLang(settings.lang);
    syncPlayerLang();
    const light = settings.theme === 'light' || (settings.theme === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
    root.dataset.theme = light ? 'light' : 'dark';
    const acc = /^#[\da-f]{6}$/i.test(settings.accent) ? settings.accent : DEFAULTS.accent;
    const l = luminance(acc);
    const ink = (l + 0.05) / 0.06 > 1.05 / (l + 0.05) ? '#1c0904' : '#ffffff';
    root.style.setProperty('--acc', acc);
    root.style.setProperty('--accInk', ink);
    root.style.setProperty('--accSoft', hexA(acc, 0.18));
    document.body.classList.toggle('no-bmbar', !settings.showBookmarksBar);
    L.win.setOverlay({ color: light ? '#e9e8e4' : '#09090b', symbolColor: light ? '#141416' : '#f1efea' });
    renderEngineChips();
    renderBookmarksBar();
    if (activeTab() && activeTab().type === 'newtab') renderNewtab();
  }
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (settings.theme === 'system') applySettings(); });

  // ---------- Tabs ----------
  const strip = $('#tabstrip');

  function createTab(o = {}) {
    const type = o.type || (o.url ? 'web' : 'newtab');
    const t = {
      id: ++tabSeq, type, url: type === 'player' ? PLAYER_URL : (o.url || ''),
      title: o.title || (type === 'player' ? 'Lumen Player' : type === 'newtab' ? 'Neuer Tab' : hostOf(o.url) || 'Lädt …'),
      favicon: null, loading: false, audible: false, muted: false,
      wv: null, ready: false, zoom: 1, error: null, pending: null, runQueue: [], pwOffer: null
    };
    let idx = tabs.length;
    if (typeof o.index === 'number') idx = Math.max(0, Math.min(o.index, tabs.length));
    else if (o.afterActive) {
      const a = tabs.findIndex((x) => x.id === activeId);
      if (a >= 0) idx = a + 1;
    }
    tabs.splice(idx, 0, t);
    if (type !== 'newtab') {
      const url = type === 'player' ? (o.url || PLAYER_URL) : o.url;
      if (o.lazy) t.pending = url; else mountView(t, url);
    }
    if (o.active !== false) activate(t.id); else renderTabs();
    saveSession();
    return t;
  }

  function mountView(t, url) {
    const wv = document.createElement('webview');
    wv.setAttribute('partition', t.type === 'player' ? PPART : PART);
    wv.setAttribute('allowpopups', '');
    wv.setAttribute('plugins', ''); // PDF-Viewer
    wv.setAttribute('webpreferences', 'spellcheck=yes');
    if (t.type === 'player') {
      wv.classList.add('player');
      t.runQueue.push(langCode());
    }
    wv.dataset.tab = t.id;
    wv.src = url;
    t.wv = wv;
    t.ready = false;
    t.pending = null;
    bindView(t, wv);
    $('#views').appendChild(wv);
    if (t.id === activeId) wv.classList.add('show');
  }

  function unmountView(t) {
    if (t.wv) { t.wv.remove(); t.wv = null; }
    t.wcId = null;
    t.ready = false;
    t.pending = null;
    t.loading = false;
    t.audible = false;
  }

  function bindView(t, wv) {
    const isAct = () => t.id === activeId;
    wv.addEventListener('did-attach', () => {
      try { t.wcId = wv.getWebContentsId(); } catch (_) { t.wcId = null; }
      if (t.type !== 'web' || !t.wcId) return;
      if (t.extReq) { L.ext.tabReady(t.extReq, t.wcId); t.extReq = null; }
      if (isAct()) { L.ext.select(t.wcId); updateShield(); updateMediaBtn(); }
    });
    wv.addEventListener('dom-ready', () => {
      t.ready = true;
      try {
        if (t.zoom !== 1) wv.setZoomFactor(t.zoom);
        if (t.muted) wv.setAudioMuted(true);
      } catch (_) { /* noch nicht bereit */ }
      if (t.runQueue.length) {
        const q = t.runQueue; t.runQueue = [];
        q.forEach((c) => wv.executeJavaScript(c).catch(() => {}));
      }
      if (isAct()) updateToolbar();
    });
    wv.addEventListener('did-start-loading', () => {
      t.loading = true; t.error = null;
      renderTab(t);
      if (isAct()) { updateToolbar(); renderError(); }
    });
    wv.addEventListener('did-navigate', () => { if (isAct()) updateShield(); });
    wv.addEventListener('did-stop-loading', () => {
      t.loading = false;
      renderTab(t);
      if (isAct()) updateToolbar();
    });
    wv.addEventListener('did-navigate', (e) => {
      if (t.type === 'web') { t.url = e.url; t.favicon = null; }
      t.audible = false;
      onNavigated(t);
    });
    wv.addEventListener('did-navigate-in-page', (e) => {
      if (!e.isMainFrame || t.type !== 'web') return;
      t.url = e.url;
      onNavigated(t);
    });
    wv.addEventListener('page-title-updated', (e) => {
      t.title = e.title || t.title;
      renderTab(t);
      if (isAct()) document.title = t.title + ' – Lumen';
      if (t.type === 'web') recordHistory(t);
      saveSession();
    });
    wv.addEventListener('page-favicon-updated', (e) => {
      if (t.type !== 'web') return;
      const list = e.favicons || [];
      t.favicon = list.find(isHttp) || list[0] || null;
      renderTab(t);
      const b = findBookmark(t.url);
      if (b && t.favicon && b.favicon !== t.favicon) { b.favicon = t.favicon; saveBookmarks(); renderBookmarksBar(); }
    });
    wv.addEventListener('did-fail-load', (e) => {
      if (!e.isMainFrame || e.errorCode === -3) return;
      t.error = { code: e.errorCode, desc: e.errorDescription, url: e.validatedURL || t.url };
      t.loading = false;
      renderTab(t);
      if (isAct()) { renderError(); updateToolbar(); }
    });
    wv.addEventListener('render-process-gone', () => {
      t.error = { code: 'crash', desc: 'Die Seite ist abgestürzt.', url: t.url };
      renderTab(t);
      if (isAct()) renderError();
    });
    wv.addEventListener('enter-html-full-screen', () => document.body.classList.add('html-fs'));
    wv.addEventListener('leave-html-full-screen', () => document.body.classList.remove('html-fs'));
    wv.addEventListener('media-started-playing', () => { t.audible = true; renderTab(t); });
    wv.addEventListener('media-paused', () => { t.audible = false; renderTab(t); });
    wv.addEventListener('update-target-url', (e) => { if (isAct()) setStatus(e.url); });
    wv.addEventListener('found-in-page', (e) => { if (isAct()) updateFindCount(e.result); });
    wv.addEventListener('close', () => closeTab(t.id));
  }

  function onNavigated(t) {
    renderTab(t);
    if (t.id === activeId) updateToolbar();
    if (t.type === 'web') recordHistory(t);
    saveSession();
  }

  const recordHistory = debounce((t) => {
    if (!isHttp(t.url)) return;
    const top = hist[0];
    if (top && top.url === t.url) { top.title = t.title; if (t.favicon) top.favicon = t.favicon; }
    else hist.unshift({ url: t.url, title: t.title, favicon: t.favicon, time: Date.now() });
    if (hist.length > 3000) hist.length = 3000;
    L.history.add({ url: t.url, title: t.title, favicon: t.favicon }).catch(() => {});
  }, 300);

  function tabEl(t) {
    let el = strip.querySelector(`.tab[data-id="${t.id}"]`);
    if (!el) {
      el = document.createElement('div');
      el.className = 'tab';
      el.dataset.id = t.id;
      el.draggable = true;
      el.setAttribute('role', 'tab');
      el.innerHTML = `<span class="fav"></span><span class="ttl" data-noi18n></span><button class="aud" tabindex="-1" hidden></button><button class="x" tabindex="-1" aria-label="Tab schliessen">${icon('x')}</button>`;
    }
    return el;
  }

  function paintTab(el, t) {
    el.classList.toggle('active', t.id === activeId);
    el.setAttribute('aria-selected', t.id === activeId);
    el.classList.toggle('player', t.type === 'player');
    el.title = (t.title || '') + (t.type === 'web' && t.url ? '\n' + t.url : '');
    const fk = t.loading ? 'L' : t.error ? 'E' : t.type === 'player' ? 'P' : t.type === 'newtab' ? 'N' : (t.favicon || (isFile(t.url) ? 'F' : 'G'));
    if (el.dataset.fk !== fk) {
      el.dataset.fk = fk;
      const f = el.querySelector('.fav');
      if (t.loading) f.innerHTML = '<i class="spin"></i>';
      else if (t.error) f.innerHTML = icon('warn');
      else if (t.type === 'player') f.innerHTML = icon('lumen');
      else if (t.type === 'newtab') f.innerHTML = icon('lens');
      else if (t.favicon) f.innerHTML = favImg(t.favicon, t.title, t.url);
      else f.innerHTML = icon(isFile(t.url) ? 'file' : 'globe');
    }
    el.querySelector('.ttl').textContent = t.type === 'newtab' ? I18N.t('Neuer Tab') : (t.title || hostOf(t.url) || I18N.t('Neuer Tab'));
    const a = el.querySelector('.aud');
    a.hidden = !(t.audible || t.muted);
    a.innerHTML = icon(t.muted ? 'mute' : 'vol');
    a.title = t.muted ? 'Ton einschalten' : 'Tab stummschalten';
  }

  function renderTab(t) {
    const el = strip.querySelector(`.tab[data-id="${t.id}"]`);
    if (el) paintTab(el, t);
  }

  function renderTabs() {
    const ids = new Set(tabs.map((t) => String(t.id)));
    $$('.tab', strip).forEach((el) => { if (!ids.has(el.dataset.id)) el.remove(); });
    tabs.forEach((t) => {
      const el = tabEl(t);
      paintTab(el, t);
      strip.appendChild(el);
    });
    fitTabs();
  }

  function fitTabs() {
    const w = strip.clientWidth / Math.max(1, tabs.length);
    $$('.tab', strip).forEach((el) => el.classList.toggle('tiny', w < 72));
  }
  window.addEventListener('resize', debounce(() => { fitTabs(); layoutBookmarksBar(); }, 80));

  function activate(id) {
    const t = getTab(id);
    if (!t) return;
    activeId = id;
    if (t.pending) mountView(t, t.pending);
    tabs.forEach((x) => { if (x.wv) x.wv.classList.toggle('show', x.id === id); });
    const nt = t.type === 'newtab';
    $('#newtab').classList.toggle('show', nt);
    document.body.classList.remove('html-fs');
    renderTabs();
    updateToolbar();
    if (t.wcId && t.type === 'web') L.ext.select(t.wcId);
    updateShield();
    updateMediaBtn();
    renderError();
    closeFind();
    hidePwBubble();
    setStatus('');
    if (nt) {
      renderNewtab();
      requestAnimationFrame(() => $('#ntInput').focus());
    } else if (t.wv) {
      requestAnimationFrame(() => { if (document.activeElement !== $('#omniInput')) t.wv.focus(); });
    }
    const el = strip.querySelector(`.tab[data-id="${id}"]`);
    if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    saveSession();
  }

  function closeTab(id) {
    const i = tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const t = tabs[i];
    if (t.type !== 'newtab') {
      closedTabs.push({ type: t.type, url: t.url || t.pending, title: t.title, index: i });
      if (closedTabs.length > 25) closedTabs.shift();
    }
    unmountView(t);
    tabs.splice(i, 1);
    if (!tabs.length) { createTab(); return; }
    if (activeId === id) activate(tabs[Math.min(i, tabs.length - 1)].id);
    else renderTabs();
    saveSession();
  }

  function reopenTab() {
    const c = closedTabs.pop();
    if (!c) return;
    createTab({ type: c.type, url: c.url, title: c.title, index: c.index });
  }

  function cycleTab(d) {
    const i = tabs.findIndex((t) => t.id === activeId);
    activate(tabs[(i + d + tabs.length) % tabs.length].id);
  }

  function toggleMute(t) {
    if (!t || !t.wv) return;
    t.muted = !t.muted;
    try { t.wv.setAudioMuted(t.muted); } catch (_) { /* noch nicht bereit */ }
    renderTab(t);
  }

  function duplicateTab(t) {
    if (t.type === 'newtab') createTab({ afterActive: true });
    else if (t.type === 'player') openInLumen(null);
    else createTab({ url: t.url, afterActive: true });
  }

  function closeOthers(t, onlyRight) {
    const i = tabs.indexOf(t);
    tabs.filter((x, j) => x !== t && (!onlyRight || j > i)).forEach((x) => closeTab(x.id));
  }

  // Tab-Leiste: Klicks, Ziehen, Kontextmenü
  strip.addEventListener('mousedown', (e) => {
    const el = e.target.closest('.tab');
    if (!el) return;
    const id = +el.dataset.id;
    if (e.button === 1) { e.preventDefault(); closeTab(id); return; }
    if (e.button === 0 && !e.target.closest('button')) activate(id);
  });
  strip.addEventListener('click', (e) => {
    const el = e.target.closest('.tab');
    if (!el) return;
    const t = getTab(+el.dataset.id);
    if (e.target.closest('.x')) closeTab(t.id);
    else if (e.target.closest('.aud')) toggleMute(t);
  });
    strip.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.tab');
    if (!el) return;
    e.preventDefault();
    const t = getTab(+el.dataset.id);
    showMenu([
      { label: 'Neuer Tab rechts', icon: 'plus', fn: () => createTab({ index: tabs.indexOf(t) + 1 }) },
      { label: 'Neu laden', icon: 'reload', disabled: !t.wv, fn: () => reloadTab(t) },
      { label: 'Duplizieren', icon: 'copy', fn: () => duplicateTab(t) },
      { label: t.muted ? 'Ton einschalten' : 'Tab stummschalten', icon: t.muted ? 'vol' : 'mute', disabled: !t.wv, fn: () => toggleMute(t) },
      { label: 'Als Lesezeichen speichern', icon: 'star', disabled: t.type !== 'web', fn: () => { activate(t.id); bookmarkActive(); } },
      { sep: true },
      { label: 'Andere Tabs schliessen', fn: () => closeOthers(t, false), disabled: tabs.length < 2 },
      { label: 'Tabs rechts schliessen', fn: () => closeOthers(t, true), disabled: tabs.indexOf(t) === tabs.length - 1 },
      { label: 'Tab schliessen', icon: 'x', kbd: 'Strg+W', fn: () => closeTab(t.id) }
    ], e.clientX, e.clientY);
  });
  let dragTab = null;
  strip.addEventListener('dragstart', (e) => {
    const el = e.target.closest('.tab');
    if (!el) return;
    dragTab = +el.dataset.id;
    el.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'lumen-tab');
  });
  strip.addEventListener('dragover', (e) => {
    if (dragTab == null) return;
    e.preventDefault();
    const el = e.target.closest('.tab');
    $$('.tab', strip).forEach((x) => x.classList.toggle('drop-before', x === el && +x.dataset.id !== dragTab));
  });
  strip.addEventListener('drop', (e) => {
    if (dragTab == null) return;
    e.preventDefault();
    const el = e.target.closest('.tab');
    const from = tabs.findIndex((t) => t.id === dragTab);
    if (from >= 0) {
      const [m] = tabs.splice(from, 1);
      const to = el ? tabs.findIndex((t) => t.id === +el.dataset.id) : tabs.length;
      tabs.splice(to < 0 ? tabs.length : to, 0, m);
    }
    dragTab = null;
    renderTabs();
    saveSession();
  });
  strip.addEventListener('dragend', () => { dragTab = null; $$('.tab', strip).forEach((x) => x.classList.remove('dragging', 'drop-before')); });

  // ---------- Navigation ----------
  function go(raw, o = {}) {
    const url = resolveInput(raw);
    if (!url) return;
    if (url.startsWith('lumen://')) { openInternal(url.slice(8), o); return; }
    if (!o.noLumen && settings.autoLumen) {
      const yt = YTP.parse(url);
      if (yt) { openInLumen(yt); return; }
    }
    const t = o.newTab ? null : (o.tab || activeTab());
    if (!t) { createTab({ url, active: o.active !== false, afterActive: true }); return; }
    loadInTab(t, url);
  }

  function loadInTab(t, url) {
    t.error = null;
    t.pwOffer = null;
    if (t.id === activeId) hidePwBubble();
    if (t.type !== 'web') {
      unmountView(t);
      t.type = 'web';
      t.url = url;
      t.title = hostOf(url) || 'Lädt …';
      t.favicon = null;
      mountView(t, url);
      activate(t.id);
      return;
    }
    t.url = url;
    if (t.pending) { t.pending = url; activate(t.id); return; }
    if (t.ready) t.wv.loadURL(url).catch(() => {});
    else t.wv.src = url;
    if (t.id === activeId) { updateToolbar(); renderError(); t.wv.focus(); }
  }

  function toNewtab(t = activeTab()) {
    if (!t) return;
    if (t.type !== 'newtab') {
      unmountView(t);
      t.type = 'newtab'; t.url = ''; t.title = 'Neuer Tab'; t.favicon = null; t.error = null;
    }
    activate(t.id);
  }

  function openInternal(name, o = {}) {
    name = name.replace(/\/+$/, '');
    const map = {
      settings: () => openPanel('settings'), bookmarks: () => openPanel('bookmarks'), history: () => openPanel('history'),
      extensions: () => openPanel('extensions'), downloads: () => openPanel('downloads'), player: () => openInLumen(null),
      newtab: () => (o.newTab ? createTab() : toNewtab(o.tab))
    };
    (map[name] || map.newtab)();
  }

  function reloadTab(t = activeTab(), hard = false) {
    if (!t || !t.wv) return;
    if (t.error && t.error.url && t.ready) { t.wv.loadURL(t.error.url).catch(() => {}); return; }
    if (!t.ready) return;
    if (hard) t.wv.reloadIgnoringCache(); else t.wv.reload();
  }

  function goBack() { const t = activeTab(); if (t && t.ready) try { if (t.wv.canGoBack()) t.wv.goBack(); } catch (_) { /* egal */ } }
  function goFwd() { const t = activeTab(); if (t && t.ready) try { if (t.wv.canGoForward()) t.wv.goForward(); } catch (_) { /* egal */ } }

  // ---------- Werkzeugleiste ----------
  const cwsId = (u) => { const m = /^https:\/\/(?:chromewebstore\.google\.com\/detail\/(?:[^/]+\/)?|chrome\.google\.com\/webstore\/detail\/(?:[^/]+\/)?)([a-p]{32})/.exec(u || ''); return m ? m[1] : null; };
  const displayURL = (t) => { if (t.type === 'newtab') return ''; if (t.type === 'player') return 'lumen://player'; const u = t.url || t.pending || ''; if (isFile(u)) { try { return decodeURIComponent(u.replace(/^file:\/\/\//i, '')).replace(/\//g, '\\'); } catch (_) { return u; } } return u; };

  function updateToolbar() {
    const t = activeTab();
    if (!t) return;
    let back = false, fwd = false;
    if (t.wv && t.ready) { try { back = t.wv.canGoBack(); fwd = t.wv.canGoForward(); } catch (_) { /* egal */ } }
    $('#backBtn').disabled = !back;
    $('#fwdBtn').disabled = !fwd;
    const rb = $('#reloadBtn');
    rb.innerHTML = icon(t.loading ? 'x' : 'reload');
    rb.title = t.loading ? 'Laden stoppen (Esc)' : 'Neu laden (Strg+R)';
    rb.disabled = t.type === 'newtab';
    const inp = $('#omniInput');
    if (document.activeElement !== inp) inp.value = displayURL(t);
    const sec = $('#secureIco');
    if (t.type === 'player') { sec.innerHTML = icon('lumen'); sec.title = 'Lumen Player'; }
    else if (t.type === 'newtab' || !t.url) { sec.innerHTML = ''; sec.title = ''; }
    else if (isFile(t.url)) { sec.innerHTML = icon('file'); sec.title = 'Lokale Datei'; }
    else if (/^https:/.test(t.url)) { sec.innerHTML = icon('lock'); sec.title = 'Verbindung ist sicher (HTTPS)'; }
    else if (/^http:/.test(t.url)) { sec.innerHTML = icon('warn', 'warn'); sec.title = 'Nicht sicher – unverschlüsselte Verbindung'; }
    else { sec.innerHTML = icon('globe'); sec.title = ''; }
    const bm = t.type === 'web' ? findBookmark(t.url) : null;
    const star = $('#starBtn');
    star.hidden = t.type !== 'web';
    star.innerHTML = icon(bm ? 'star-f' : 'star');
    star.classList.toggle('on', !!bm);
    star.title = bm ? 'Lesezeichen bearbeiten (Strg+D)' : 'Lesezeichen setzen (Strg+D)';
    $('#lumenBtn').hidden = !(t.type === 'web' && YTP.parse(t.url));
    $('#pwBtn').hidden = !t.pwOffer;
    $('#pwBtn').title = t.pwOffer && t.pwOffer.update ? 'Passwort aktualisieren?' : 'Passwort speichern?';
    $('#cwsBtn').hidden = !(t.type === 'web' && cwsId(t.url));
    const zb = $('#zoomBadge');
    zb.hidden = !t.wv || Math.abs(t.zoom - 1) < 0.01;
    zb.textContent = Math.round(t.zoom * 100) + ' %';
    document.title = (t.title ? t.title + ' – ' : '') + 'Lumen';
  }

  function setStatus(u) {
    const s = $('#status');
    if (u) { s.textContent = u; s.classList.add('on'); } else s.classList.remove('on');
  }

  function renderError() {
    const t = activeTab();
    const box = $('#errorPage');
    if (!t || !t.error || t.type === 'newtab') { box.hidden = true; return; }
    const e = t.error;
    const MAP = {
      '-105': ['Seite nicht gefunden', `Die Adresse von ${hostOf(e.url) || 'dieser Seite'} konnte nicht aufgelöst werden. Ist sie richtig geschrieben?`],
      '-106': ['Keine Internetverbindung', 'Prüfe dein WLAN oder Netzwerkkabel und versuche es erneut.'],
      '-102': ['Verbindung abgelehnt', `${hostOf(e.url)} hat die Verbindung abgelehnt.`],
      '-118': ['Zeitüberschreitung', `${hostOf(e.url)} hat zu lange nicht geantwortet.`],
      '-137': ['Seite nicht gefunden', 'Der Name konnte nicht aufgelöst werden.'],
      '-200': ['Zertifikat ungültig', 'Die Verbindung ist nicht sicher. Lumen hat die Seite zu deinem Schutz nicht geladen.'],
      '-201': ['Zertifikat abgelaufen', 'Das Sicherheitszertifikat dieser Seite ist abgelaufen.'],
      crash: ['Diese Seite ist abgestürzt', 'Lade sie neu, um es noch einmal zu versuchen.']
    };
    const [title, text] = MAP[String(e.code)] || ['Seite nicht erreichbar', `${hostOf(e.url) || 'Die Seite'} konnte nicht geladen werden.`];
    $('#errTitle').textContent = title;
    $('#errText').textContent = text;
    $('#errCode').textContent = (e.desc || '') + (typeof e.code === 'number' ? ` (${e.code})` : '');
    box.hidden = false;
  }
  $('#errRetry').onclick = () => reloadTab();
  $('#errSearch').onclick = () => { const t = activeTab(); if (t && t.error) go(searchURL(hostOf(t.error.url) || t.error.url), { noLumen: true }); };

  // ---------- Vorschläge (Adresszeile & Startseite) ----------
  function localMatches(q) {
    const s = q.toLowerCase();
    const out = [];
    const seen = new Set();
    const add = (kind, it) => {
      if (seen.has(it.url) || out.length >= 4) return;
      seen.add(it.url);
      out.push({ kind, label: it.title || it.url, sub: hostOf(it.url), value: it.url, fav: it.favicon, isUrl: true });
    };
    bookmarks.forEach((b) => { if ((b.title || '').toLowerCase().includes(s) || b.url.toLowerCase().includes(s)) add('star', b); });
    for (const h of hist) { if (out.length >= 4) break; if ((h.title || '').toLowerCase().includes(s) || h.url.toLowerCase().includes(s)) add('clock', h); }
    return out;
  }

  function makeSuggest(input, box, onGo) {
    let items = [], sel = -1, seq = 0, typed = '';
    const close = () => { items = []; sel = -1; box.classList.remove('open'); box.innerHTML = ''; };
    const render = () => {
      box.innerHTML = items.map((it, i) => `<div class="sg ${i === sel ? 'sel' : ''}" data-i="${i}" role="option">${it.isUrl && it.fav ? favImg(it.fav, it.label, it.value) : icon(it.kind)}<span class="sg-t" data-noi18n>${esc(it.label)}</span>${it.sub ? `<span class="sg-s">${esc(it.sub)}</span>` : ''}</div>`).join('');
      box.classList.toggle('open', items.length > 0);
    };
    const update = debounce(async () => {
      const q = input.value.trim();
      typed = input.value;
      const my = ++seq;
      if (!q) { close(); return; }
      const looksUrl = !/\s/.test(q) && /\.[a-z]{2,}|^localhost|:\/\//i.test(q);
      items = [{ kind: looksUrl ? 'globe' : 'search', label: q, sub: looksUrl ? 'Öffnen' : engine().name + ' – Suche', value: q }].concat(localMatches(q));
      sel = -1;
      render();
      // Schon beim Tippen die Verbindung aufbauen (DNS, TCP, TLS) – die Seite ist nach Enter schneller da
      preconnect(resolveInput(q));
      const hit = items.find((x, i) => i > 0 && /^https?:/i.test(String(x.value || '')));
      if (hit) preconnect(hit.value);
      if (!settings.suggestions || looksUrl) return;
      const rem = await L.suggest(q, settings.engine).catch(() => []);
      if (my !== seq || document.activeElement !== input) return;
      const seen = new Set(items.map((x) => String(x.label).toLowerCase()));
      rem.filter((s) => !seen.has(s.toLowerCase())).slice(0, 6).forEach((s) => items.push({ kind: 'search', label: s, value: s }));
      render();
    }, 110);
    input.addEventListener('input', update);
    input.addEventListener('focus', () => input.select());
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!items.length) return;
        e.preventDefault();
        sel = e.key === 'ArrowDown' ? Math.min(items.length - 1, sel + 1) : Math.max(-1, sel - 1);
        input.value = sel >= 0 ? (items[sel].isUrl ? items[sel].value : items[sel].label) : typed;
        render();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const it = sel >= 0 ? items[sel] : null;
        const v = it ? it.value : input.value;
        const newTab = e.altKey || e.ctrlKey && e.shiftKey;
        close();
        onGo(v, { newTab });
      } else if (e.key === 'Escape') {
        if (items.length) { close(); input.value = typed; } else { input.blur(); }
      }
    });
    input.addEventListener('blur', () => setTimeout(close, 120));
    box.addEventListener('mousedown', (e) => {
      const el = e.target.closest('.sg');
      if (!el) return;
      e.preventDefault();
      const it = items[+el.dataset.i];
      close();
      onGo(it.value, { newTab: e.button === 1 || e.ctrlKey });
    });
    return { close };
  }

  makeSuggest($('#omniInput'), $('#omniSug'), (v, o) => {
    $('#omniInput').blur();
    go(v, { newTab: o.newTab });
  });
  $('#omniInput').addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== $('#omniInput')) updateToolbar(); }, 130));
  makeSuggest($('#ntInput'), $('#ntSug'), (v, o) => { $('#ntInput').value = ''; go(v, { newTab: o.newTab }); });
  $('#ntSearch').addEventListener('submit', (e) => e.preventDefault());

  function focusOmni() {
    const t = activeTab();
    if (t && t.type === 'newtab' && !document.body.classList.contains('app-fs')) { $('#ntInput').focus(); return; }
    if (appFs) document.body.classList.add('reveal');
    const i = $('#omniInput');
    i.focus();
    i.select();
  }

  // ---------- Suchmaschinen-Auswahl ----------
  function engineMenu(anchor) {
    const r = anchor.getBoundingClientRect();
    const items = [{ head: 'Suchen mit' }].concat(engineList().map((e) => ({
      label: e.name, html: engIco(e), on: e.key === settings.engine, kbd: e.kw ? e.kw + ' …' : '', fn: () => setEngine(e.key)
    })));
    const t = activeTab();
    items.push({ sep: true },
      { label: 'Suchmaschinen verwalten', icon: 'gear', fn: () => openPanel('settings', 'search') },
      { label: 'Seite im Standardbrowser öffnen', icon: 'ext', disabled: !(t && t.type === 'web' && isHttp(t.url)), fn: () => L.openExternal(t.url) });
    showMenu(items, r.left, r.bottom + 6);
  }
  function renderEngineChips() {
    const e = engine();
    $('#engineBtn').innerHTML = engIco(e) + icon('down');
    $('#engineBtn').title = `Suche mit ${e.name} – klicken zum Wechseln`;
    $('#ntEngine').innerHTML = engIco(e, true);
    $('#ntInput').placeholder = `Mit ${e.name} suchen oder Adresse eingeben`;
    $('#ntEngines').innerHTML = engineList().map((x) => `<button class="eng-pill ${x.key === e.key ? 'on' : ''}" data-k="${x.key}" role="radio" aria-checked="${x.key === e.key}">${engIco(x)}${esc(x.name)}</button>`).join('');
  }
  $('#engineBtn').onclick = (e) => engineMenu(e.currentTarget);
  $('#ntEngine').onclick = (e) => engineMenu(e.currentTarget);
  $('#ntEngines').onclick = (e) => { const b = e.target.closest('.eng-pill'); if (b) { setEngine(b.dataset.k); $('#ntInput').focus(); } };

  // ---------- Lesezeichen ----------
  const normURL = (u) => String(u || '').replace(/#.*$/, '').replace(/\/+$/, '');
  const findBookmark = (url) => { if (!url) return null; const n = normURL(url); return bookmarks.find((b) => normURL(b.url) === n) || null; };

  function refreshBookmarks() {
    renderBookmarksBar();
    updateToolbar();
    if (panelName === 'bookmarks') renderPanel();
    const t = activeTab();
    if (t && t.type === 'newtab') renderTiles();
  }

  function bookmarkActive() {
    const t = activeTab();
    if (!t || t.type !== 'web' || !isHttp(t.url)) { toast('Diese Seite kann nicht als Lesezeichen gespeichert werden'); return; }
    let b = findBookmark(t.url);
    if (b) { editBookmark(b); return; }
    b = { id: uid(), title: t.title || hostOf(t.url), url: t.url, favicon: t.favicon || null, quick: false, created: Date.now() };
    bookmarks.push(b);
    saveBookmarks();
    refreshBookmarks();
    toast('Lesezeichen gespeichert', { label: 'Bearbeiten', fn: () => editBookmark(b) });
  }

  function removeBookmark(id) {
    const b = bookmarks.find((x) => x.id === id);
    bookmarks = bookmarks.filter((x) => x.id !== id);
    saveBookmarks();
    refreshBookmarks();
    if (b) toast('Lesezeichen entfernt', { label: 'Rückgängig', fn: () => { bookmarks.push(b); saveBookmarks(); refreshBookmarks(); } });
  }

  function editBookmark(b, isNew = false) {
    openModal({
      title: isNew ? 'Lesezeichen hinzufügen' : 'Lesezeichen bearbeiten',
      body: `<label class="fld"><span>Name</span><input class="pin" id="bmT" value="${esc(b.title)}"></label>
        <label class="fld"><span>Adresse</span><input class="pin" id="bmU" value="${esc(b.url)}" placeholder="https://…"></label>
        <label class="chk"><input type="checkbox" id="bmQ" ${b.quick ? 'checked' : ''}> Auf der Startseite im Schnellzugriff zeigen</label>`,
      focus: '#bmT',
      actions: [
        !isNew && { label: 'Entfernen', danger: true, fn: () => removeBookmark(b.id) },
        { label: 'Abbrechen' },
        { label: 'Speichern', primary: true, fn: () => {
          const u = resolveInput($('#bmU').value);
          if (!u || !/^(https?|file):/i.test(u)) { $('#bmU').focus(); return false; }
          b.url = u;
          b.title = $('#bmT').value.trim() || hostOf(u);
          b.quick = $('#bmQ').checked;
          if (!bookmarks.includes(b)) bookmarks.push(b);
          saveBookmarks();
          refreshBookmarks();
          return true;
        } }
      ].filter(Boolean)
    });
  }

  function openBookmark(b, e) {
    if (e && (e.button === 1 || e.ctrlKey || e.metaKey)) go(b.url, { newTab: true, active: false });
    else go(b.url);
  }

  function bookmarkMenu(b, x, y) {
    showMenu([
      { label: 'Öffnen', icon: 'globe', fn: () => go(b.url) },
      { label: 'In neuem Tab öffnen', icon: 'plus', fn: () => go(b.url, { newTab: true }) },
      { label: 'Bearbeiten', icon: 'edit', fn: () => editBookmark(b) },
      { label: b.quick ? 'Aus Schnellzugriff entfernen' : 'Zum Schnellzugriff', icon: 'star', fn: () => { b.quick = !b.quick; saveBookmarks(); refreshBookmarks(); } },
      { label: 'Adresse kopieren', icon: 'copy', fn: () => navigator.clipboard.writeText(b.url) },
      { sep: true },
      { label: 'Löschen', icon: 'trash', fn: () => removeBookmark(b.id) }
    ], x, y);
  }

  function renderBookmarksBar() {
    const bar = $('#bmbar');
    if (!bookmarks.length) {
      bar.innerHTML = `<span class="bm-hint">${icon('star')} Lesezeichen erscheinen hier – klicke auf den Stern in der Adresszeile oder drücke Strg+D.</span>`;
      return;
    }
    bar.innerHTML = bookmarks.map((b) => `<button class="bm" data-id="${b.id}" title="${esc(b.title)}\n${esc(b.url)}">${favImg(b.favicon, b.title, b.url)}<span data-noi18n>${esc(b.title)}</span></button>`).join('') +
      `<button class="bm more" id="bmMore" hidden title="Weitere Lesezeichen">${icon('chev')}</button>`;
    layoutBookmarksBar();
  }
  function layoutBookmarksBar() {
    const bar = $('#bmbar');
    const more = $('#bmMore');
    if (!more) return;
    const items = $$('.bm:not(.more)', bar);
    items.forEach((el) => { el.hidden = false; });
    more.hidden = true;
    const limit = bar.clientWidth - 46;
    let hiddenAny = false;
    items.forEach((el) => {
      if (el.offsetLeft + el.offsetWidth > limit) { el.hidden = true; hiddenAny = true; }
    });
    more.hidden = !hiddenAny;
  }
  $('#bmbar').addEventListener('click', (e) => {
    const el = e.target.closest('.bm');
    if (!el) return;
    if (el.id === 'bmMore') {
      const r = el.getBoundingClientRect();
      const rest = $$('.bm[hidden]:not(.more)', $('#bmbar')).map((x) => bookmarks.find((b) => b.id === x.dataset.id)).filter(Boolean);
      showMenu(rest.map((b) => ({ label: b.title, html: favImg(b.favicon, b.title, b.url), fn: () => go(b.url) })), r.right - 260, r.bottom + 4);
      return;
    }
    const b = bookmarks.find((x) => x.id === el.dataset.id);
    if (b) openBookmark(b, e);
  });
  $('#bmbar').addEventListener('auxclick', (e) => {
    const el = e.target.closest('.bm');
    const b = el && bookmarks.find((x) => x.id === el.dataset.id);
    if (b && e.button === 1) openBookmark(b, e);
  });
  $('#bmbar').addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.bm');
    const b = el && bookmarks.find((x) => x.id === el.dataset.id);
    e.preventDefault();
    if (b) bookmarkMenu(b, e.clientX, e.clientY);
    else showMenu([
      { label: 'Lesezeichen hinzufügen …', icon: 'plus', fn: () => editBookmark({ id: uid(), title: '', url: '', quick: false, created: Date.now() }, true) },
      { label: 'Lesezeichen verwalten', icon: 'book', fn: () => openPanel('bookmarks') },
      { label: 'Lesezeichenleiste ausblenden', icon: 'x', fn: toggleBookmarksBar }
    ], e.clientX, e.clientY);
  });
  function toggleBookmarksBar() {
    settings.showBookmarksBar = !settings.showBookmarksBar;
    saveSettings();
    applySettings();
    toast(settings.showBookmarksBar ? 'Lesezeichenleiste eingeblendet' : 'Lesezeichenleiste ausgeblendet (Strg+Shift+B)');
  }

  function importBookmarksHTML(text) {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    let n = 0;
    doc.querySelectorAll('a[href]').forEach((a) => {
      const url = a.getAttribute('href');
      if (!isHttp(url) || findBookmark(url)) return;
      bookmarks.push({ id: uid(), title: (a.textContent || '').trim() || hostOf(url), url, favicon: null, quick: false, created: Date.now() });
      n++;
    });
    saveBookmarks();
    refreshBookmarks();
    toast(n ? `${n} Lesezeichen importiert` : 'Keine neuen Lesezeichen gefunden');
  }
  function exportBookmarks() {
    const rows = bookmarks.map((b) => `    <DT><A HREF="${esc(b.url)}" ADD_DATE="${Math.round((b.created || Date.now()) / 1000)}">${esc(b.title)}</A>`).join('\n');
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Lumen Lesezeichen</H1>\n<DL><p>\n${rows}\n</DL><p>\n`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    a.download = 'lumen-lesezeichen.html';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ---------- Startseite ----------
  (function buildRing() {
    const g = $('#ntRing');
    let s = '';
    for (let i = 0; i < 24; i++) {
      const r = i * 15;
      s += `<line x1="120" y1="10" x2="120" y2="22" opacity=".9" transform="rotate(${r} 120 120)"/><line x1="120" y1="10" x2="120" y2="16" opacity=".5" transform="rotate(${r + 7.5} 120 120)"/>`;
    }
    g.innerHTML = s;
  })();

  function tickClock() {
    const d = new Date();
    $('#ntTime').textContent = d.toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' });
    $('#ntDate').textContent = d.toLocaleDateString(LOC(), { weekday: 'long', day: 'numeric', month: 'long' });
    const h = d.getHours();
    $('#ntGreet').textContent = h < 5 ? 'Gute Nacht' : h < 11 ? 'Guten Morgen' : h < 14 ? 'Schönen Mittag' : h < 18 ? 'Guten Nachmittag' : h < 22 ? 'Guten Abend' : 'Gute Nacht';
  }
  setInterval(() => { if ($('#newtab').classList.contains('show')) tickClock(); }, 10000);

  function renderNewtab() {
    const nt = $('#newtab');
    nt.className = 'show bg-' + (settings.background === 'image' && !isHttp(settings.bgImage) ? 'lumen' : settings.background) +
      (settings.showClock ? '' : ' no-clock') + (settings.showTiles ? '' : ' no-tiles') + (settings.showNews ? '' : ' no-news') +
      ' layout-' + settings.newsLayout;
    $('.nt-bg', nt).style.backgroundImage = settings.background === 'image' && isHttp(settings.bgImage) ? `url("${settings.bgImage.replace(/"/g, '%22')}")` : '';
    tickClock();
    renderTiles();
    if (settings.showNews) {
      if (!news.loadedAt || Date.now() - news.loadedAt > 15 * 60 * 1000) loadNews(false);
      else renderNews();
    }
    const ver = window.__lumenInfo;
    $('#ntFoot').textContent = ver ? `Lumen Browser ${ver.version} · Chromium ${ver.chrome.split('.')[0]}` : '';
  }

  function renderTiles() {
    const quick = bookmarks.filter((b) => b.quick);
    const list = (quick.length ? quick : bookmarks).slice(0, 11);
    $('#ntTiles').innerHTML = list.map((b) => `<div class="tile" data-id="${b.id}" title="${esc(b.url)}"><div class="tic">${favImg(b.favicon, b.title, b.url)}</div><span data-noi18n>${esc(b.title)}</span><button class="te" data-edit="${b.id}" aria-label="Bearbeiten">${icon('dots')}</button></div>`).join('') +
      `<div class="tile add" id="tileAdd" title="Verknüpfung hinzufügen"><div class="tic">${icon('plus')}</div><span>Hinzufügen</span></div>`;
  }
  $('#ntTiles').addEventListener('click', (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) { e.stopPropagation(); const b = bookmarks.find((x) => x.id === ed.dataset.edit); const r = ed.getBoundingClientRect(); if (b) bookmarkMenu(b, r.left, r.bottom + 4); return; }
    if (e.target.closest('#tileAdd')) { editBookmark({ id: uid(), title: '', url: '', quick: true, created: Date.now() }, true); return; }
    const el = e.target.closest('.tile');
    const b = el && bookmarks.find((x) => x.id === el.dataset.id);
    if (b) openBookmark(b, e);
  });
  $('#ntTiles').addEventListener('auxclick', (e) => {
    const el = e.target.closest('.tile');
    const b = el && bookmarks.find((x) => x.id === el.dataset.id);
    if (b && e.button === 1) openBookmark(b, e);
  });
  $('#ntTiles').addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.tile');
    const b = el && bookmarks.find((x) => x.id === el.dataset.id);
    if (b) { e.preventDefault(); bookmarkMenu(b, e.clientX, e.clientY); }
  });

  // News
  const news = { items: [], errors: [], loading: false, loadedAt: 0 };
  async function loadNews(force) {
    if (news.loading) return;
    const feeds = (settings.feeds || []).filter((f) => f.enabled);
    news.loading = true;
    renderNews();
    const r = await NEWS.load(feeds, L.fetchText, { force, perFeed: settings.newsPerFeed }).catch(() => ({ items: [], errors: [] }));
    Object.assign(news, r, { loading: false, loadedAt: Date.now() });
    renderNews();
  }
  function renderNews() {
    const feeds = (settings.feeds || []).filter((f) => f.enabled);
    const cats = ['Alle', ...new Set(feeds.map((f) => f.cat || 'Allgemein'))];
    if (!cats.includes(settings.newsCat)) settings.newsCat = 'Alle';
    $('#newsCats').innerHTML = cats.map((c) => `<button class="${c === settings.newsCat ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
    const grid = $('#newsGrid');
    $('#newsRefresh').innerHTML = news.loading ? '<i class="spin"></i>' : icon('reload');
    if (news.loading && !news.items.length) {
      grid.innerHTML = Array.from({ length: 6 }, (_, i) => `<div class="card skel ${i === 0 ? 'feat' : ''}"><div class="card-img"></div><div class="card-b"><div class="skl" style="width:30%"></div><div class="skl" style="width:90%;height:16px"></div><div class="skl" style="width:70%"></div></div></div>`).join('');
      $('#newsInfo').textContent = 'Lädt …';
      return;
    }
    if (!feeds.length) {
      grid.innerHTML = `<div class="news-empty"><b>Keine Quellen aktiv</b>Füge unter „Anpassen“ deine Lieblings-News hinzu.</div>`;
      $('#newsInfo').textContent = '';
      return;
    }
    const items = news.items.filter((it) => settings.newsCat === 'Alle' || it.cat === settings.newsCat).slice(0, 36);
    if (!items.length) {
      grid.innerHTML = `<div class="news-empty"><b>Gerade keine Schlagzeilen</b>${news.errors.length ? 'Die Quellen sind nicht erreichbar – bist du online?' : 'Versuche es gleich noch einmal.'}</div>`;
    } else {
      let featDone = false;
      grid.innerHTML = items.map((it) => {
        const feat = !featDone && it.img && settings.newsLayout === 'cards';
        if (feat) featDone = true;
        return `<article class="card ${feat ? 'feat' : ''} ${it.img ? '' : 'noimg'}" data-url="${esc(it.link)}" tabindex="0">
          <div class="card-img">${it.img ? `<img src="${esc(it.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div>
          <div class="card-b"><div class="card-m"><span class="src">${esc(it.source)}</span><span>${esc(NEWS.ago(it.date))}</span></div>
          <h3 data-noi18n>${esc(it.title)}</h3>${it.summary ? `<p data-noi18n>${esc(it.summary)}</p>` : ''}</div></article>`;
      }).join('');
      $$('.card-img img', grid).forEach((img) => { img.onerror = () => img.closest('.card').classList.add('noimg'); });
    }
    const errs = news.errors.length;
    $('#newsInfo').textContent = errs ? `${errs} Quelle${errs > 1 ? 'n' : ''} nicht erreichbar` : (news.loadedAt ? 'Aktualisiert ' + new Date(news.loadedAt).toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' }) : '');
    $('#newsInfo').title = news.errors.map((e) => `${e.feed.name}: ${e.message}`).join('\n');
  }
  $('#newsCats').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; settings.newsCat = b.dataset.c; saveSettings(); renderNews(); };
  $('#newsRefresh').onclick = () => loadNews(true);
  $('#newsCustomize').onclick = () => openPanel('settings', 'news');
  $('#newsGrid').addEventListener('click', (e) => {
    const c = e.target.closest('.card[data-url]');
    if (c) go(c.dataset.url, { newTab: e.ctrlKey || e.metaKey, active: !(e.ctrlKey || e.metaKey), noLumen: false });
  });
  $('#newsGrid').addEventListener('auxclick', (e) => {
    const c = e.target.closest('.card[data-url]');
    if (c && e.button === 1) go(c.dataset.url, { newTab: true, active: false });
  });
  $('#newsGrid').addEventListener('keydown', (e) => {
    const c = e.target.closest('.card[data-url]');
    if (c && e.key === 'Enter') go(c.dataset.url);
  });

  // ---------- Lumen Player ----------
  function runInPlayer(t, code) {
    if (t.wv && t.ready) t.wv.executeJavaScript(code).catch(() => {});
    else t.runQueue.push(code);
  }
  function openInLumen(yt, o = {}) {
    let t = tabs.find((x) => x.type === 'player');
    if (!t) {
      let url = PLAYER_URL;
      if (yt) {
        const p = new URLSearchParams();
        if (yt.id) p.set('v', yt.id);
        if (yt.list) p.set('list', yt.list);
        if (yt.t) p.set('t', yt.t);
        if (o.queueOnly) p.set('add', '1');
        url += '?' + p;
      }
      createTab({ type: 'player', url, active: !o.queueOnly, afterActive: true });
      if (o.queueOnly) toast('Zur Lumen-Warteschlange hinzugefügt', { label: 'Öffnen', fn: () => openInLumen(null) });
      return;
    }
    if (!o.queueOnly) activate(t.id);
    else if (t.pending) mountView(t, t.pending);
    if (yt) runInPlayer(t, `window.LumenYT && LumenYT.${o.queueOnly ? 'add' : 'play'}(${JSON.stringify(yt)})`);
    if (o.queueOnly) toast('Zur Lumen-Warteschlange hinzugefügt', { label: 'Öffnen', fn: () => openInLumen(null) });
  }
  $('#lumenBtn').onclick = () => {
    const t = activeTab();
    const yt = t && YTP.parse(t.url);
    if (!yt) return;
    if (t.ready) t.wv.executeJavaScript('document.querySelectorAll("video").forEach(v=>v.pause())').catch(() => {});
    openInLumen(yt);
  };
  $('#playerBtn').onclick = () => openInLumen(null);

  // ---------- Dateien öffnen ----------
  function openURLs(urls) {
    urls.forEach((u, i) => {
      const t = activeTab();
      if (i === 0 && t && t.type === 'newtab') go(u, { noLumen: true });
      else go(u, { newTab: true, noLumen: true });
    });
  }
  async function openFiles() {
    const urls = await L.openFile().catch(() => []);
    if (urls && urls.length) openURLs(urls);
  }

  // ---------- Standard-Apps (Windows) ----------
  async function renderDefaults() {
    const box = $('#defBox');
    if (!box) return;
    const s = await L.defaults.status().catch(() => ({ supported: false }));
    if (!box.isConnected) return;
    if (!s.supported) { box.innerHTML = '<p class="note" style="margin:0">Nur unter Windows verfügbar.</p>'; return; }
    const st = (ok) => `<span class="defstate ${ok ? 'ok' : ''}">${ok ? icon('check') + 'Lumen' : 'Andere App'}</span>`;
    box.innerHTML = `
      <div class="defrow"><div class="lt"><b>Standardbrowser für Links</b><small>http- und https-Links aus anderen Programmen</small></div>${st(s.browser)}</div>
      <div class="defrow"><div class="lt"><b>PDF-Dateien</b><small>Doppelklick auf eine .pdf-Datei</small></div>${st(s.pdf)}</div>
      ${s.registered && !s.pathOk ? '<p class="note">Lumen wurde verschoben – bitte erneut festlegen.</p>' : ''}
      <div class="row" style="margin-top:12px">
        ${s.browser && s.pdf && s.pathOk ? '' : `<button class="btn sm primary" id="defSet">${icon('star')}Lumen als Standard festlegen</button>`}
        <button class="btn sm" id="defOpen">${icon('gear')}Windows-Einstellungen</button>
        <button class="btn sm" id="defCheck">${icon('reload')}Erneut prüfen</button>
        ${s.registered ? `<button class="btn sm danger" id="defRemove">Abmelden</button>` : ''}
      </div>
      <p class="note">Windows erlaubt keiner App, sich selbst zum Standard zu machen. Lumen meldet sich an und öffnet die Windows-Einstellungen – dort wählst du „Lumen Browser“ als Webbrowser und für .pdf aus.</p>`;
  }
  window.addEventListener('focus', () => { if (panelName === 'settings') renderDefaults(); });

  // ---------- Passwörter ----------
  function tabForWc(wcId) {
    return tabs.find((x) => { try { return x.wv && x.ready && x.wv.getWebContentsId() === wcId; } catch (_) { return false; } });
  }
  function showPwBubble() {
    const t = activeTab();
    const o = t && t.pwOffer;
    if (!o) return;
    const b = $('#pwBubble');
    $('#pwTitle').textContent = o.update ? 'Passwort aktualisieren?' : 'Passwort speichern?';
    $('#pwSite').textContent = hostOf(o.origin) || o.origin;
    $('#pwUser').value = o.username || '';
    $('#pwPass').value = '•'.repeat(Math.max(8, o.length || 8));
    $('#pwNever').hidden = !!o.update;
    $('#pwSave').textContent = o.update ? 'Übernehmen' : 'Speichern';
    b.hidden = false;
    const r = $('#pwBtn').getBoundingClientRect();
    const w = b.offsetWidth;
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.right + 16 - w));
    b.style.left = left + 'px';
    b.style.top = (r.bottom + 12) + 'px';
    b.style.setProperty('--arrow', Math.max(12, left + w - (r.left + r.width / 2) - 6) + 'px');
    setTimeout(() => { const u = $('#pwUser'); if (!u.value) u.focus(); else $('#pwSave').focus(); }, 30);
  }
  function hidePwBubble() { $('#pwBubble').hidden = true; }
  async function decidePw(action) {
    const t = activeTab();
    const o = t && t.pwOffer;
    if (!o) { hidePwBubble(); return; }
    hidePwBubble();
    if (action === 'later') { updateToolbar(); return; }
    t.pwOffer = null;
    updateToolbar();
    const ok = await L.pw.decide({ id: o.id, action, username: $('#pwUser').value }).catch(() => false);
    if (!ok) { toast('Das Angebot ist abgelaufen – melde dich erneut an'); return; }
    if (action === 'save') toast(o.update ? 'Passwort aktualisiert' : 'Passwort gespeichert', { label: 'Verwalten', fn: () => openPanel('passwords') });
    if (action === 'never') toast('Lumen speichert für diese Website keine Passwörter mehr');
    if (panelName === 'passwords') renderPanel();
  }
  L.on('pw:offer', (o) => {
    const t = tabForWc(o.wcId) || activeTab();
    if (!t) return;
    t.pwOffer = o;
    if (t.id === activeId) { updateToolbar(); showPwBubble(); }
  });
  $('#pwBtn').onclick = () => ($('#pwBubble').hidden ? showPwBubble() : hidePwBubble());
  $('#pwSave').onclick = () => decidePw('save');
  $('#pwNever').onclick = () => decidePw('never');
  $('#pwLater').onclick = () => decidePw('later');
  $('#pwX').onclick = () => decidePw('later');
  $('#pwUser').addEventListener('keydown', (e) => { if (e.key === 'Enter') decidePw('save'); if (e.key === 'Escape') decidePw('later'); });

  async function renderPasswordsPanel(body) {
    const prevQ = ($('#pwQ', body) || {}).value || '';
    const d = (await L.pw.list().catch(() => null)) || { available: true, items: [], never: [] };
    body.innerHTML = `<div class="pw-note">${icon(d.available ? 'lock' : 'warn')}<span>${d.available ? 'Passwörter werden mit der Verschlüsselung deines Systems gespeichert und verlassen deinen Computer nie.' : 'Verschlüsselung nicht verfügbar – Passwörter können nicht gespeichert werden.'}</span></div>
      <div class="pbar"><input class="pin" id="pwQ" type="search" placeholder="Passwörter durchsuchen" value="${esc(prevQ)}"></div>
      <div id="pwList"></div>
      <div class="psec"><h3>Nie gespeichert</h3><div id="pwNeverList"></div></div>`;
    const draw = () => {
      const q = $('#pwQ', body).value.trim().toLowerCase();
      const items = d.items.filter((x) => !q || x.origin.toLowerCase().includes(q) || (x.username || '').toLowerCase().includes(q))
        .sort((a, b) => hostOf(a.origin).localeCompare(hostOf(b.origin)) || (a.username || '').localeCompare(b.username || ''));
      $('#pwList', body).innerHTML = items.length ? items.map((x) => `<div class="pwrow" data-id="${esc(x.id)}">${letterIco(hostOf(x.origin), x.origin)}
          <div class="lt" data-noi18n><b>${esc(hostOf(x.origin))}</b><small>${esc(x.username || '–')}</small></div>
          <code data-noi18n>••••••••</code>
          <button class="tbtn sm ia" data-eye title="Anzeigen">${icon('eye')}</button>
          <button class="tbtn sm ia" data-copy title="Passwort kopieren">${icon('copy')}</button>
          <button class="tbtn sm ia" data-open title="Website öffnen">${icon('ext')}</button>
          <button class="tbtn sm ia" data-del title="Löschen">${icon('trash')}</button></div>`).join('')
        : `<div class="empty-st">${icon('key')}<b>${d.items.length ? 'Nichts gefunden' : 'Noch keine gespeicherten Passwörter'}</b>${d.items.length ? '' : 'Wenn du dich irgendwo anmeldest, fragt Lumen, ob es das Passwort speichern soll.'}</div>`;
      $('#pwNeverList', body).innerHTML = d.never.length ? d.never.map((o) => `<div class="pwrow">${letterIco(hostOf(o), o)}<div class="lt" data-noi18n><b>${esc(hostOf(o))}</b><small>${esc(o)}</small></div><button class="btn sm" data-unnever="${esc(o)}">Entfernen</button></div>`).join('')
        : '<p class="note">Keine Websites.</p>';
    };
    draw();
    $('#pwQ', body).oninput = draw;
    body.onclick = async (e) => {
      const un = e.target.closest('[data-unnever]');
      if (un) { await L.pw.unnever(un.dataset.unnever); renderPanel(); return; }
      const row = e.target.closest('.pwrow[data-id]');
      if (!row) return;
      const id = row.dataset.id;
      const x = d.items.find((y) => y.id === id);
      if (e.target.closest('[data-eye]')) {
        const code = $('code', row);
        const btn = e.target.closest('[data-eye]');
        if (code.classList.contains('shown')) { code.textContent = '••••••••'; code.classList.remove('shown'); btn.innerHTML = icon('eye'); return; }
        const pw = await L.pw.reveal(id).catch(() => null);
        if (pw == null) { toast('Passwort konnte nicht entschlüsselt werden'); return; }
        code.textContent = pw;
        code.classList.add('shown');
        btn.innerHTML = icon('eyeoff');
        setTimeout(() => { if (code.isConnected && code.classList.contains('shown')) { code.textContent = '••••••••'; code.classList.remove('shown'); btn.innerHTML = icon('eye'); } }, 30000);
      } else if (e.target.closest('[data-copy]')) {
        toast((await L.pw.copy(id).catch(() => false)) ? 'Passwort kopiert' : 'Passwort konnte nicht entschlüsselt werden');
      } else if (e.target.closest('[data-open]')) {
        if (x) { closePanel(); go(x.origin, { newTab: true, noLumen: true }); }
      } else if (e.target.closest('[data-del]')) {
        openModal({
          title: 'Passwort löschen?',
          body: `<p class="muted" style="margin:0" data-noi18n>${esc(hostOf(x.origin))} · ${esc(x.username || '–')}</p>`,
          actions: [{ label: 'Abbrechen' }, { label: 'Löschen', primary: true, fn: () => { L.pw.remove(id).then(() => { toast('Passwort gelöscht'); renderPanel(); }); } }]
        });
      }
    };
  }

  // ---------- Sprache ----------
  const langCode = () => `window.LumenI18n && LumenI18n.setLang(${JSON.stringify(settings.lang)}); try { localStorage.setItem('lumenyt:lang', ${JSON.stringify(JSON.stringify(settings.lang))}); } catch (e) {}`;
  function setLanguage(l) {
    settings.lang = l === 'en' ? 'en' : 'de';
    saveSettings();
    applySettings();
    renderTabs();
    renderNews();
    if (panelName) renderPanel();
    toast(settings.lang === 'en' ? 'Lumen is now in English' : 'Lumen ist jetzt auf Deutsch');
  }
  function syncPlayerLang() {
    tabs.filter((x) => x.type === 'player' && x.wv).forEach((t) => runInPlayer(t, langCode()));
  }

  // ---------- Erweiterungen ----------
  // Die Knöpfe der Erweiterungen zeichnet <browser-action-list> (Popups, Badges, Rechtsklick-Menü).
  let extCache = [];
  async function refreshExtBar() {
    extCache = await L.ext.list().catch(() => []);
    if (panelName === 'extensions') renderPanel();
  }
  const refreshExtSoon = debounce(refreshExtBar, 250);
  L.on('ext:changed', refreshExtSoon);
  $('#extMgr').addEventListener('click', () => openPanel('extensions'));

  // Erweiterungen dürfen Tabs öffnen, wechseln und schliessen (chrome.tabs)
  const tabByWc = (wcId) => tabs.find((x) => x.wcId === wcId);
  L.on('ext:create-tab', (d) => {
    if (!d) return;
    const t = createTab({ url: d.url || 'about:blank', active: d.active !== false, afterActive: true });
    if (t.wcId) L.ext.tabReady(d.req, t.wcId); else t.extReq = d.req;
  });
  L.on('ext:select-tab', (wcId) => { const t = tabByWc(wcId); if (t) activate(t.id); });
  L.on('ext:remove-tab', (wcId) => { const t = tabByWc(wcId); if (t) closeTab(t.id); });

  // ---------- Video-Downloader ----------
  const mediaCounts = new Map();
  function updateMediaBtn() {
    const t = activeTab();
    const n = t && t.wcId && t.type === 'web' ? (mediaCounts.get(t.wcId) || 0) : 0;
    $('#mediaBtn').classList.toggle('has', n > 0);
    $('#mediaBtn').title = n ? `${n} ${n === 1 ? 'Video' : 'Videos'} auf dieser Seite herunterladen` : 'Video-Downloader – auf dieser Seite noch kein Video gefunden';
    $('#mediaBadge').textContent = n ? (n > 9 ? '9+' : String(n)) : '';
  }
  L.on('media:changed', (d) => {
    mediaCounts.set(d.wcId, d.count);
    const t = activeTab();
    if (t && t.wcId === d.wcId) updateMediaBtn();
  });
  const fmtSize = (b) => (!b ? '' : b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
  $('#mediaBtn').addEventListener('click', async (e) => {
    const t = activeTab();
    const r = e.currentTarget.getBoundingClientRect();
    const data = t && t.wcId && t.type === 'web' ? await L.media.list(t.wcId).catch(() => null) : null;
    if (!data || !data.items.length) {
      showMenu([
        { head: 'Video-Downloader' },
        { label: 'Noch kein Video gefunden – starte das Video auf der Seite', icon: 'play', disabled: true },
        { label: 'Nicht möglich: YouTube, Netflix & Co. (DRM), Livestreams', icon: 'warn', disabled: true },
        { sep: true },
        { label: 'Downloads anzeigen', icon: 'folder', fn: () => openPanel('downloads') }
      ], r.left, r.bottom + 6);
      return;
    }
    const items = [{ head: (data.title || 'Videos auf dieser Seite').slice(0, 60) }];
    const dl = (it, v) => async () => {
      try { await L.media.download(t.wcId, it.id, v); } catch (err) { toast('Download nicht möglich: ' + cleanErr(err)); }
    };
    for (const it of data.items) {
      if (it.kind === 'hls') {
        if (it.drm) { items.push({ label: 'Stream mit DRM-Schutz – nicht möglich', icon: 'lock', disabled: true }); continue; }
        if (it.live) { items.push({ label: 'Livestream – nicht möglich', icon: 'warn', disabled: true }); continue; }
        for (const v of it.variants) {
          const q = v.height ? `${v.height}p` : 'Stream';
          const extra = [it.duration, v.bandwidth ? `≈ ${fmtSize(v.bandwidth / 8 * (durSec(it.duration) || 0))}` : ''].filter((x) => x && !/≈ $/.test(x)).join(' · ');
          items.push({ label: `${q} · MP4${extra ? ' · ' + extra : ''}${v.separateAudio ? ' · Ton separat' : ''}`, icon: 'download', fn: dl(it, v.index) });
        }
      } else {
        const ext = (it.mime.split('/')[1] || 'Video').toUpperCase().replace('QUICKTIME', 'MOV').replace('MPEG', 'MP3');
        items.push({ label: `${it.mime.startsWith('audio/') ? 'Audio' : 'Video'} · ${ext}${it.size ? ' · ' + fmtSize(it.size) : ''}`, icon: 'download', fn: dl(it, 0) });
      }
    }
    items.push({ sep: true }, { label: 'Downloads anzeigen', icon: 'folder', fn: () => openPanel('downloads') });
    showMenu(items, r.left, r.bottom + 6);
  });
  function durSec(s) {
    if (!s) return 0;
    return s.split(':').map(Number).reduce((a, b) => a * 60 + b, 0);
  }

  // ---------- Werbeblocker ----------
  const abCounts = new Map();
  let abState = null;
  async function updateShield() {
    const t = activeTab();
    const b = $('#abBtn');
    if (!b) return;
    abState = await L.adblock.state(t && t.type === 'web' ? t.url : '').catch(() => null);
    const on = abState && abState.enabled && abState.status === 'ready';
    const here = on && t && t.type === 'web' && abState.host && !abState.allowed;
    let n = t && t.wcId ? abCounts.get(t.wcId) : 0;
    if (t && t.wcId && n === undefined) { n = await L.adblock.count(t.wcId).catch(() => 0); abCounts.set(t.wcId, n); }
    b.classList.toggle('on', !!here);
    b.classList.toggle('paused', !!(on && abState.allowed));
    const badge = $('#abBadge');
    badge.hidden = !(here && n > 0);
    badge.textContent = n > 99 ? '99+' : String(n || '');
    b.title = !abState || abState.status === 'error' ? 'Werbeblocker: Filterlisten konnten nicht geladen werden'
      : abState.status === 'loading' ? 'Werbeblocker: Filterlisten werden geladen …'
      : !abState.enabled ? 'Werbeblocker ist aus'
      : abState.allowed ? 'Werbeblocker ist auf dieser Website aus'
      : `Werbeblocker: ${n || 0} blockiert`;
  }
  L.on('adblock:count', (d) => {
    abCounts.set(d.wcId, d.n);
    const t = activeTab();
    if (t && t.wcId === d.wcId) updateShield();
  });
  L.on('adblock:changed', () => updateShield());
  $('#abBtn').addEventListener('click', async (e) => {
    const t = activeTab();
    await updateShield();
    const st = abState || { enabled: false };
    const host = t && t.type === 'web' ? st.host : null;
    const n = (t && t.wcId && abCounts.get(t.wcId)) || 0;
    const reload = () => { if (t && t.wv) t.wv.reload(); };
    const r = e.currentTarget.getBoundingClientRect();
    showMenu([
      { head: 'Werbeblocker' },
      ...(st.status === 'error' ? [{ label: 'Filterlisten konnten nicht geladen werden', icon: 'warn', disabled: true }] : []),
      ...(st.status === 'loading' ? [{ label: 'Filterlisten werden geladen …', icon: 'reload', disabled: true }] : []),
      ...(host && st.enabled ? [
        { label: `${n} blockiert auf dieser Seite`, icon: 'shield', disabled: true },
        st.allowed
          ? { label: `Auf ${host} wieder einschalten`, icon: 'shield', fn: async () => { await L.adblock.allow(host, false); reload(); } }
          : { label: `Auf ${host} ausschalten`, icon: 'x', fn: async () => { await L.adblock.allow(host, true); reload(); } },
        { sep: true }
      ] : []),
      { label: st.enabled ? 'Überall ausschalten' : 'Werbeblocker einschalten', icon: st.enabled ? 'x' : 'shield', fn: async () => { await L.adblock.enable(!st.enabled); reload(); } },
      { label: 'Einstellungen', icon: 'gear', fn: () => openPanel('extensions') }
    ], r.left, r.bottom + 6);
  });

  async function installExt(input, btn) {
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="spin"></i> Installiere …'; }
    try {
      const x = await L.ext.install(input);
      toast(`${x ? x.name : 'Erweiterung'} wurde installiert`);
    } catch (e) {
      toast('Installation fehlgeschlagen: ' + cleanErr(e));
    }
    if (btn) { btn.disabled = false; btn.innerHTML = 'Installieren'; }
    refreshExtBar();
  }
  $('#cwsBtn').onclick = () => {
    const t = activeTab();
    const id = t && cwsId(t.url);
    if (!id) return;
    toast('Erweiterung wird aus dem Chrome Web Store geladen …');
    installExt(id, null);
  };

  // ---------- Downloads ----------
  function renderDlBadge() {
    const active = [...downloads.values()].filter((d) => d.state === 'progressing' || d.state === 'paused').length;
    const b = $('#dlBadge');
    b.hidden = !active;
    b.textContent = active;
    $('#dlBtn').classList.toggle('active', active > 0);
  }
  L.on('download', (d) => {
    const prev = downloads.get(d.id);
    downloads.set(d.id, { ...(prev || {}), ...d });
    if (!prev) toast(`Download gestartet: ${d.name}`, { label: 'Anzeigen', fn: () => openPanel('downloads') });
    if (d.state === 'completed' && prev && prev.state !== 'completed') {
      if (VIEWABLE.test(d.path || d.name)) toast(`Fertig: ${d.name}`, { label: 'Öffnen', fn: () => openURLs([fileURL(d.path)]) });
      else toast(`Fertig: ${d.name}`, { label: 'Im Ordner zeigen', fn: () => L.showItem(d.path) });
    }
    if (d.state === 'interrupted' && (!prev || prev.state !== 'interrupted')) toast(`Download fehlgeschlagen: ${d.name}${d.error ? ' – ' + d.error : ''}`);
    renderDlBadge();
    if (panelName === 'downloads') renderPanel();
  });

  // ---------- Suchen in der Seite ----------
  function openFind() {
    const t = activeTab();
    if (!t || !t.wv || !t.ready) return;
    $('#findBar').hidden = false;
    const i = $('#findInput');
    i.focus();
    i.select();
    if (i.value) doFind(true, false);
  }
  function doFind(fresh, back) {
    const t = activeTab();
    if (!t || !t.wv || !t.ready) return;
    const q = $('#findInput').value;
    if (!q) { t.wv.stopFindInPage('clearSelection'); $('#findCount').textContent = ''; return; }
    t.wv.findInPage(q, { forward: !back, findNext: !!fresh });
  }
  function updateFindCount(r) {
    if (r && r.finalUpdate !== false) $('#findCount').textContent = r.matches ? `${r.activeMatchOrdinal}/${r.matches}` : 'Keine Treffer';
  }
  function closeFind() {
    if ($('#findBar').hidden) return;
    $('#findBar').hidden = true;
    const t = activeTab();
    if (t && t.wv && t.ready) { try { t.wv.stopFindInPage('keepSelection'); } catch (_) { /* egal */ } t.wv.focus(); }
  }
  $('#findInput').addEventListener('input', debounce(() => doFind(true, false), 120));
  $('#findInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); doFind(false, e.shiftKey); }
    if (e.key === 'Escape') closeFind();
  });
  $('#findPrev').onclick = () => doFind(false, true);
  $('#findNext').onclick = () => doFind(false, false);
  $('#findClose').onclick = closeFind;

  // ---------- Zoom ----------
  const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  function zoom(dir) {
    const t = activeTab();
    if (!t || !t.wv || !t.ready) return;
    if (dir === 0) t.zoom = 1;
    else {
      const i = ZOOMS.findIndex((z) => Math.abs(z - t.zoom) < 0.01);
      t.zoom = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? 7 : i) + dir))];
    }
    t.wv.setZoomFactor(t.zoom);
    updateToolbar();
    return t.zoom;
  }
  $('#zoomBadge').onclick = () => zoom(0);

  // ---------- Popup-Menü ----------
  function showMenu(items, x, y) {
    const layer = $('#menuLayer');
    const m = $('#popmenu');
    m.innerHTML = items.map((it, i) => {
      if (it.sep) return '<div class="msep"></div>';
      if (it.head) return `<div class="mhead">${esc(it.head)}</div>`;
      if (it.zoom) return `<div class="mzoom"><span>Zoom</span><button class="tbtn sm" data-z="-1">${icon('zout')}</button><b id="mZoom">${it.zoom}</b><button class="tbtn sm" data-z="1">${icon('zin')}</button><button class="tbtn sm" data-fs title="Vollbild (F11)">${icon('fs')}</button></div>`;
      return `<button class="mi ${it.on ? 'on' : ''}" data-i="${i}" ${it.disabled ? 'disabled' : ''} role="menuitem">${it.html || (it.icon ? icon(it.icon) : '<span style="width:17px"></span>')}<span>${esc(it.label)}</span>${it.on ? `<span class="mk">${icon('check')}</span>` : it.kbd ? `<span class="mk">${esc(it.kbd)}</span>` : ''}</button>`;
    }).join('');
    layer.hidden = false;
    const W = innerWidth, H = innerHeight;
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(x, W - r.width - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, H - r.height - 8)) + 'px';
    m.onclick = (e) => {
      const z = e.target.closest('[data-z]');
      if (z) { const v = zoom(+z.dataset.z); if (v) $('#mZoom').textContent = Math.round(v * 100) + ' %'; return; }
      if (e.target.closest('[data-fs]')) { hideMenu(); L.win.toggleFullscreen(); return; }
      const b = e.target.closest('.mi');
      if (!b) return;
      const it = items[+b.dataset.i];
      hideMenu();
      if (it && it.fn) it.fn();
    };
    const first = m.querySelector('.mi:not(:disabled)');
    if (first) first.focus();
  }
  function hideMenu() { $('#menuLayer').hidden = true; }
  $('#menuLayer').addEventListener('mousedown', (e) => { if (e.target.id === 'menuLayer') hideMenu(); });
  $('#menuLayer').addEventListener('contextmenu', (e) => { e.preventDefault(); hideMenu(); });
  $('#menuLayer').addEventListener('keydown', (e) => {
    const list = $$('#popmenu .mi:not(:disabled)');
    const i = list.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); (list[i + 1] || list[0]).focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (list[i - 1] || list[list.length - 1]).focus(); }
    if (e.key === 'Escape') hideMenu();
  });

  function mainMenu() {
    const r = $('#menuBtn').getBoundingClientRect();
    const t = activeTab();
    showMenu([
      { label: 'Neuer Tab', icon: 'plus', kbd: 'Strg+T', fn: () => createTab() },
      { label: 'Datei öffnen …', icon: 'open', kbd: 'Strg+O', fn: openFiles },
      { label: 'Lumen Player', icon: 'lumen', kbd: 'Strg+Shift+Y', fn: () => openInLumen(null) },
      { label: 'Geschlossenen Tab öffnen', icon: 'reload', kbd: 'Strg+Shift+T', disabled: !closedTabs.length, fn: reopenTab },
      { sep: true },
      { label: 'Verlauf', icon: 'clock', kbd: 'Strg+H', fn: () => openPanel('history') },
      { label: 'Downloads', icon: 'download', kbd: 'Strg+J', fn: () => openPanel('downloads') },
      { label: 'Lesezeichen', icon: 'book', kbd: 'Strg+Shift+O', fn: () => openPanel('bookmarks') },
      { label: 'Passwörter', icon: 'key', fn: () => openPanel('passwords') },
      { label: 'Erweiterungen', icon: 'puzzle', fn: () => openPanel('extensions') },
      { sep: true },
      { zoom: t && t.wv ? Math.round(t.zoom * 100) + ' %' : '100 %' },
      { label: 'Auf Seite suchen …', icon: 'search', kbd: 'Strg+F', disabled: !(t && t.wv), fn: openFind },
      { label: 'Im Standardbrowser öffnen', icon: 'ext', disabled: !(t && t.type === 'web' && isHttp(t.url)), fn: () => L.openExternal(t.url) },
      { label: 'Entwicklertools', icon: 'code', kbd: 'F12', disabled: !(t && t.wv), fn: devtools },
      { sep: true },
      { label: settings.lang === 'en' ? 'Deutsch' : 'English', icon: 'globe', kbd: settings.lang === 'en' ? 'DE' : 'EN', fn: () => setLanguage(settings.lang === 'en' ? 'de' : 'en') },
      { label: 'Einstellungen', icon: 'gear', kbd: 'Strg+,', fn: () => openPanel('settings') }
    ], r.right - 270, r.bottom + 6);
  }
  $('#menuBtn').onclick = mainMenu;

  function devtools() {
    const t = activeTab();
    if (!t || !t.wv || !t.ready) return;
    if (t.wv.isDevToolsOpened()) t.wv.closeDevTools(); else t.wv.openDevTools();
  }

  // ---------- Modal ----------
  let modalKeys = null;
  function openModal({ title, body, actions = [], focus }) {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = body;
    const box = $('#modalActions');
    box.innerHTML = actions.map((a, i) => `<button class="btn ${a.primary ? 'primary' : ''} ${a.danger ? 'danger' : ''}" data-i="${i}">${esc(a.label)}</button>`).join('');
    box.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const a = actions[+b.dataset.i];
      if (a.fn && a.fn() === false) return;
      closeModal();
    };
    $('#modalWrap').hidden = false;
    modalKeys = (e) => {
      if (e.key === 'Escape') closeModal();
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { const p = actions.findIndex((a) => a.primary); if (p >= 0) box.querySelector(`[data-i="${p}"]`).click(); }
    };
    $('#modalWrap').addEventListener('keydown', modalKeys);
    setTimeout(() => { const f = focus ? $(focus) : $('#modalBody input, #modalActions .primary'); if (f) { f.focus(); if (f.select) f.select(); } }, 30);
  }
  function closeModal() {
    $('#modalWrap').hidden = true;
    if (modalKeys) $('#modalWrap').removeEventListener('keydown', modalKeys);
    modalKeys = null;
  }
  $('#modalWrap').addEventListener('mousedown', (e) => { if (e.target.id === 'modalWrap') closeModal(); });

  // ---------- Toast ----------
  let toastT;
  function toast(msg, action) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button>${esc(action.label)}</button>` : '');
    if (action) el.querySelector('button').onclick = () => { el.classList.remove('on'); action.fn(); };
    el.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.remove('on'), action ? 5000 : 2600);
  }

  // ---------- Seitenpanel ----------
  let panelName = null;
  let panelScroll = null;
  const PANEL_TITLES = { passwords: 'Passwörter', settings: 'Einstellungen', bookmarks: 'Lesezeichen', history: 'Verlauf', extensions: 'Erweiterungen', downloads: 'Downloads' };
  function openPanel(name, section) {
    panelName = name;
    panelScroll = section || null;
    $('#panelTitle').textContent = PANEL_TITLES[name];
    document.body.classList.add('panel-open');
    $('#panel').setAttribute('aria-hidden', 'false');
    $('#panelBody').scrollTop = 0;
    renderPanel();
  }
  function closePanel() {
    panelName = null;
    document.body.classList.remove('panel-open');
    $('#panel').setAttribute('aria-hidden', 'true');
  }
  $('#panelClose').onclick = closePanel;
  $('#scrim').onclick = closePanel;
  $('#bmBtn').onclick = () => (panelName === 'bookmarks' ? closePanel() : openPanel('bookmarks'));
  $('#dlBtn').onclick = () => (panelName === 'downloads' ? closePanel() : openPanel('downloads'));

  function renderPanel() {
    const body = $('#panelBody');
    const keep = body.scrollTop;
    ({ passwords: renderPasswordsPanel, settings: renderSettings, bookmarks: renderBookmarksPanel, history: renderHistoryPanel, extensions: renderExtPanel, downloads: renderDownloadsPanel }[panelName] || (() => {}))(body);
    if (panelScroll) {
      const s = $(`[data-sec="${panelScroll}"]`, body);
      if (s) s.scrollIntoView({ block: 'start' });
      panelScroll = null;
    } else body.scrollTop = keep;
  }

  // Lesezeichen-Panel
  function renderBookmarksPanel(body) {
    const q = ($('#bmQ', body) || {}).value || '';
    body.innerHTML = `<div class="pbar"><input class="pin" id="bmQ" type="search" placeholder="Lesezeichen durchsuchen" value="${esc(q)}"><button class="btn" id="bmAdd" title="Hinzufügen">${icon('plus')}</button><button class="btn" id="bmMenu" title="Import / Export">${icon('dots')}</button></div><div id="bmList"></div>`;
    const draw = () => {
      const s = $('#bmQ', body).value.toLowerCase();
      const list = bookmarks.filter((b) => !s || (b.title || '').toLowerCase().includes(s) || b.url.toLowerCase().includes(s));
      $('#bmList', body).innerHTML = list.length ? list.map((b) => `<div class="li" data-id="${b.id}">${favImg(b.favicon, b.title, b.url)}<div class="lt" data-noi18n><b>${esc(b.title)}</b><small>${esc(b.url)}</small></div>${b.quick ? `<span class="muted" title="Im Schnellzugriff">${icon('star-f')}</span>` : ''}<button class="tbtn sm ia" data-edit="${b.id}" title="Bearbeiten">${icon('edit')}</button><button class="tbtn sm ia" data-del="${b.id}" title="Löschen">${icon('trash')}</button></div>`).join('')
        : `<div class="empty-st">${icon('book')}<b>${bookmarks.length ? 'Nichts gefunden' : 'Noch keine Lesezeichen'}</b>${bookmarks.length ? '' : 'Klicke auf den Stern in der Adresszeile oder importiere deine Lesezeichen aus Chrome, Edge oder Firefox.'}</div>`;
    };
    draw();
    $('#bmQ', body).oninput = draw;
    $('#bmAdd', body).onclick = () => editBookmark({ id: uid(), title: '', url: '', quick: false, created: Date.now() }, true);
    $('#bmMenu', body).onclick = (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      showMenu([
        { label: 'Aus HTML importieren (Chrome, Edge, Firefox)', icon: 'import', fn: () => {
          const inp = document.createElement('input');
          inp.type = 'file';
          inp.accept = '.html,.htm';
          inp.onchange = () => { const f = inp.files[0]; if (f) f.text().then(importBookmarksHTML); };
          inp.click();
        } },
        { label: 'Als HTML exportieren', icon: 'export', disabled: !bookmarks.length, fn: exportBookmarks }
      ], r.right - 300, r.bottom + 4);
    };
    $('#bmList', body).onclick = (e) => {
      const ed = e.target.closest('[data-edit]');
      if (ed) { const b = bookmarks.find((x) => x.id === ed.dataset.edit); if (b) editBookmark(b); return; }
      const del = e.target.closest('[data-del]');
      if (del) { removeBookmark(del.dataset.del); return; }
      const li = e.target.closest('.li');
      const b = li && bookmarks.find((x) => x.id === li.dataset.id);
      if (b) { openBookmark(b, e); closePanel(); }
    };
  }

  // Verlauf-Panel
  async function renderHistoryPanel(body) {
    body.innerHTML = `<div class="pbar"><input class="pin" id="hQ" type="search" placeholder="Verlauf durchsuchen"><button class="btn danger" id="hClear">${icon('trash')}Löschen</button></div><div id="hList"><div class="empty-st"><i class="spin"></i></div></div>`;
    hist = await L.history.get().catch(() => hist);
    const draw = () => {
      const s = $('#hQ', body).value.toLowerCase();
      const list = hist.filter((h) => !s || (h.title || '').toLowerCase().includes(s) || h.url.toLowerCase().includes(s)).slice(0, 400);
      if (!list.length) { $('#hList', body).innerHTML = `<div class="empty-st">${icon('clock')}<b>${hist.length ? 'Nichts gefunden' : 'Noch kein Verlauf'}</b></div>`; return; }
      const today = new Date().toDateString();
      const yest = new Date(Date.now() - 864e5).toDateString();
      let last = '';
      $('#hList', body).innerHTML = list.map((h) => {
        const d = new Date(h.time);
        const ds = d.toDateString();
        let head = '';
        if (ds !== last) {
          last = ds;
          head = `<div class="day">${ds === today ? 'Heute' : ds === yest ? 'Gestern' : d.toLocaleDateString(LOC(), { weekday: 'long', day: 'numeric', month: 'long' })}</div>`;
        }
        return head + `<div class="li" data-url="${esc(h.url)}">${favImg(h.favicon, h.title, h.url)}<div class="lt" data-noi18n><b>${esc(h.title || h.url)}</b><small>${esc(hostOf(h.url))}</small></div><span class="ltime">${d.toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' })}</span><button class="tbtn sm ia" data-del="${h.time}" title="Entfernen">${icon('x')}</button></div>`;
      }).join('');
    };
    draw();
    $('#hQ', body).oninput = debounce(draw, 100);
    $('#hClear', body).onclick = () => openModal({
      title: 'Verlauf löschen?', body: '<p class="muted" style="margin:0">Der gesamte Browserverlauf wird entfernt. Lesezeichen bleiben erhalten.</p>',
      actions: [{ label: 'Abbrechen' }, { label: 'Verlauf löschen', primary: true, fn: () => { L.history.clear(); hist = []; draw(); toast('Verlauf gelöscht'); } }]
    });
    $('#hList', body).onclick = (e) => {
      const del = e.target.closest('[data-del]');
      if (del) { const t = +del.dataset.del; L.history.remove(t); hist = hist.filter((h) => h.time !== t); draw(); return; }
      const li = e.target.closest('.li');
      if (li) { go(li.dataset.url, { newTab: e.ctrlKey, noLumen: true }); closePanel(); }
    };
  }

  // Downloads-Panel
  function renderDownloadsPanel(body) {
    const list = [...downloads.values()].reverse();
    if (!list.length) { body.innerHTML = `<div class="empty-st">${icon('download')}<b>Noch keine Downloads</b>Heruntergeladene Dateien erscheinen hier.</div>`; return; }
    const fmt = (b) => (b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
    const ST = { progressing: 'Lädt', paused: 'Pausiert', completed: 'Fertig', cancelled: 'Abgebrochen', interrupted: 'Unterbrochen' };
    body.innerHTML = list.map((d) => {
      const p = d.total ? Math.round(d.received / d.total * 100) : 0;
      return `<div class="dl"><b>${esc(d.name)}</b><small>${ST[d.state] || d.state}${d.total ? ` · ${fmt(d.received || 0)} von ${fmt(d.total)}` : ''} · ${esc(hostOf(d.url))}</small>
        ${d.state === 'progressing' || d.state === 'paused' ? `<div class="bar"><i style="width:${p}%"></i></div><div class="row" style="margin-top:8px"><button class="btn sm" data-cancel="${d.id}">${icon('x')}Abbrechen</button></div>` : ''}
        ${d.error ? `<div class="err">${esc(d.error)}</div>` : ''}
        ${d.audioPath ? `<small>Ton als eigene Datei: ${esc(d.audioPath.split(/[\\/]/).pop())}</small>` : ''}
        ${d.state === 'completed' ? `<div class="row" style="margin-top:8px">${VIEWABLE.test(d.path || d.name) ? `<button class="btn sm" data-view="${d.id}">${icon('open')}In Lumen öffnen</button>` : ''}<button class="btn sm" data-show="${d.id}">${icon('folder')}Im Ordner zeigen</button></div>` : ''}</div>`;
    }).join('');
    body.onclick = (e) => {
      const c = e.target.closest('[data-cancel]');
      if (c) { L.dlCancel(+c.dataset.cancel); return; }
      const v = e.target.closest('[data-view]');
      if (v) { const d = downloads.get(+v.dataset.view); if (d) { closePanel(); openURLs([fileURL(d.path)]); } return; }
      const b = e.target.closest('[data-show]');
      if (b) { const d = downloads.get(+b.dataset.show); if (d) L.showItem(d.path); }
    };
  }

  // Erweiterungen-Panel
  async function renderExtPanel(body) {
    if (!$('#extIn', body)) {
      body.innerHTML = `<div class="psec"><h3>Werbeblocker</h3><div class="pcard pad" id="abCard"></div>
          <p class="note">Eingebaut, mit den Filterlisten von uBlock Origin und EasyList (Werbung und Tracker). Er ersetzt Werbeblocker-Erweiterungen, die in Lumen nicht laufen können (uBlock Origin Lite, AdGuard, Adblock Plus).</p></div>
        <div class="psec"><h3>Erweiterung hinzufügen</h3><div class="pcard pad">
          <p style="margin:0 0 12px">Öffne den <b>Chrome Web Store</b> und klicke bei einer Erweiterung auf <b>„Hinzufügen“</b> – genau wie in Chrome. Oder füge hier den Link ein.</p>
          <div class="row" style="flex-wrap:nowrap"><input class="pin" id="extIn" placeholder="https://chromewebstore.google.com/detail/…"><button class="btn primary" id="extInstall">Installieren</button></div>
          <div class="row" style="margin-top:10px"><button class="btn sm" id="extStore">${icon('ext')}Chrome Web Store öffnen</button><button class="btn sm" id="extUpdate">${icon('reload')}Nach Updates suchen</button><button class="btn sm" id="extUnpacked">${icon('folder')}Entpackt laden</button></div>
        </div></div>
        <div class="psec"><h3>Installiert</h3><div id="extList"></div>
        <p class="note">Klicke in der Werkzeugleiste auf das Symbol einer Erweiterung für ihr Menü, mit Rechtsklick gibt es Optionen. Erweiterungen können Tabs öffnen, Kontextmenü-Einträge hinzufügen und Badges anzeigen. Store-Erweiterungen werden automatisch aktualisiert.</p></div>`;
      $('#extInstall', body).onclick = (e) => installExt($('#extIn', body).value, e.currentTarget);
      $('#extIn', body).onkeydown = (e) => { if (e.key === 'Enter') $('#extInstall', body).click(); };
      $('#extStore', body).onclick = () => { closePanel(); go('https://chromewebstore.google.com/', { newTab: true }); };
      $('#extUpdate', body).onclick = async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try { await L.ext.update(); toast('Erweiterungen sind auf dem neuesten Stand'); } catch (err) { toast('Update fehlgeschlagen: ' + cleanErr(err)); }
        b.disabled = false; refreshExtBar();
      };
      $('#extUnpacked', body).onclick = async () => {
        try { const x = await L.ext.unpacked(); if (x) toast(`${x.name} geladen`); } catch (e) { toast('Laden fehlgeschlagen: ' + cleanErr(e)); }
        refreshExtBar();
      };
      $('#extList', body).onclick = async (e) => {
        const rm = e.target.closest('[data-rm]');
        const op = e.target.closest('[data-opt]');
        if (rm) {
          const x = extCache.find((k) => k.key === rm.dataset.rm);
          openModal({ title: `${x ? x.name : 'Erweiterung'} entfernen?`, body: '<p class="muted" style="margin:0">Die Erweiterung und ihre Daten werden aus Lumen entfernt.</p>',
            actions: [{ label: 'Abbrechen' }, { label: 'Entfernen', primary: true, fn: () => { L.ext.remove(rm.dataset.rm).then(refreshExtBar); } }] });
        }
        if (op) { closePanel(); go(op.dataset.opt, { newTab: true }); }
      };
      $('#extList', body).onchange = async (e) => {
        const c = e.target.closest('[data-tg]');
        if (c) { await L.ext.toggle(c.dataset.tg, c.checked); refreshExtBar(); }
      };
      $('#abCard', body).onchange = async (e) => {
        if (e.target.id === 'abOn') { await L.adblock.enable(e.target.checked); renderAbCard(body); }
      };
      $('#abCard', body).onclick = async (e) => {
        const b = e.target.closest('[data-unallow]');
        if (b) { await L.adblock.allow(b.dataset.unallow, false); renderAbCard(body); }
      };
    }
    renderAbCard(body);
    const list = await L.ext.list().catch(() => []);
    extCache = list;
    $('#extList', body).innerHTML = list.length ? list.map((x) => `<div class="ext-card">${x.icon ? `<img src="${x.icon}" alt="">` : `<div class="ph">${icon('puzzle')}</div>`}
        <div class="lt"><b>${esc(x.name)}</b><small>${esc(x.version)}${x.mv ? ' · MV' + x.mv : ''} · ${x.source === 'store' ? 'Chrome Web Store' : 'Entpackt'}</small>
        <p>${esc(x.description)}</p>${x.error ? `<div class="err">${esc(x.error)}</div>` : ''}
        <div class="row">${x.options && x.id ? `<button class="btn sm" data-opt="chrome-extension://${x.id}/${esc(x.options.replace(/^\//, ''))}">${icon('gear')}Optionen</button>` : ''}<button class="btn sm danger" data-rm="${esc(x.key)}">${icon('trash')}Entfernen</button></div></div>
        <label class="sw" title="${x.enabled ? 'Aktiv' : 'Aus'}"><input type="checkbox" data-tg="${esc(x.key)}" ${x.enabled ? 'checked' : ''}></label></div>`).join('')
      : `<div class="empty-st">${icon('puzzle')}<b>Noch keine Erweiterungen</b>Beliebt: Dark Reader, Bitwarden, Google Übersetzer, Grammarly.</div>`;
  }
  async function renderAbCard(body) {
    const st = await L.adblock.state('').catch(() => null);
    const card = $('#abCard', body);
    if (!card || !st) return;
    const status = st.status === 'ready' ? (st.enabled ? `Aktiv · ${st.total} blockiert seit dem Start` : 'Aus')
      : st.status === 'loading' ? 'Filterlisten werden geladen …' : 'Filterlisten konnten nicht geladen werden – prüfe die Internetverbindung';
    card.innerHTML = `<label class="sw"><span>Werbung und Tracker blockieren<small>${esc(status)}</small></span><input type="checkbox" id="abOn" ${st.enabled ? 'checked' : ''}></label>
      ${st.allowList.length ? `<div class="ab-allow"><small class="muted">Ausgeschaltet auf:</small>${st.allowList.map((h) => `<span class="ab-host" data-noi18n>${esc(h)}<button class="tbtn sm" data-unallow="${esc(h)}" title="Wieder einschalten">${icon('x')}</button></span>`).join('')}</div>` : ''}`;
  }

  // Einstellungen-Panel
  const ACCENTS = [['#ff4d2e', 'Signalrot'], ['#ffb02e', 'Bernstein'], ['#8b5cf6', 'Violett'], ['#2ea7ff', 'Ozean'], ['#21c79a', 'Mint'], ['#ff4d8d', 'Rosa'], ['#e8e6e3', 'Kreide']];
  function renderSettings(body) {
    const s = settings;
    const sw = (key, label, sub) => `<label class="sw"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><input type="checkbox" data-set="${key}" ${s[key] ? 'checked' : ''}></label>`;
    const seg = (key, opts) => `<div class="seg" data-seg="${key}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(s[key]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const feeds = s.feeds || [];
    const kw = Object.keys(ENGINES).map((k) => `<span>${esc(ENGINES[k].name)}</span><kbd>${ENGINES[k].kw} …</kbd>`).join('');
    body.innerHTML = `
      <div class="psec" data-sec="lang"><h3>Sprache / Language</h3>
        <div class="seg" id="langSeg" data-noi18n><button data-lang="de" class="${s.lang !== 'en' ? 'on' : ''}">Deutsch</button><button data-lang="en" class="${s.lang === 'en' ? 'on' : ''}">English</button></div>
      </div>

      <div class="psec" data-sec="search"><h3>Suche</h3>
        <div class="eng-grid">${engineList().map((e) => `<button class="eng-opt ${e.key === s.engine ? 'on' : ''}" data-eng="${e.key}">${engIco(e)}${esc(e.name)}${e.kw ? `<small>${e.kw}</small>` : ''}</button>`).join('')}</div>
        <div class="pcard pad" style="margin-top:10px">
          <div class="grid2"><label class="fld"><span>Eigene Suchmaschine – Name</span><input class="pin" id="ceName" value="${esc(s.customEngine.name)}" placeholder="z. B. Kagi"></label>
          <label class="fld"><span>Such-URL mit %s</span><input class="pin" id="ceUrl" value="${esc(s.customEngine.url)}" placeholder="https://kagi.com/search?q=%s"></label></div>
          <button class="btn sm" id="ceSave">${icon('check')}Eigene Suche speichern</button>
        </div>
        <div class="pcard" style="margin-top:10px">${sw('suggestions', 'Suchvorschläge anzeigen', 'Während du tippst, schlägt die gewählte Suchmaschine Begriffe vor')}</div>
        <p class="note">Tipp: Mit Kürzel direkt bei einer anderen Suchmaschine suchen, z. B. <kbd>yt lofi</kbd> oder <kbd>w Zürich</kbd>.</p>
        <div class="kbd-list" style="margin-top:8px">${kw}</div>
      </div>

      <div class="psec" data-sec="look"><h3>Darstellung</h3>
        <div class="pcard pad">
          <label class="fld"><span>Design</span>${seg('theme', [['dark', 'Dunkel'], ['light', 'Hell'], ['system', 'System']])}</label>
          <label class="fld"><span>Akzentfarbe</span><div class="swatches">${ACCENTS.map(([c, n]) => `<button class="swatch ${c === s.accent ? 'on' : ''}" style="--c:${c}" data-acc="${c}" title="${n}"></button>`).join('')}<input type="color" class="swatch-custom" id="accCustom" value="${esc(s.accent)}" title="Eigene Farbe"></div></label>
        </div>
        <div class="pcard" style="margin-top:10px">${sw('showBookmarksBar', 'Lesezeichenleiste anzeigen', 'Strg+Shift+B')}</div>
      </div>

      <div class="psec" data-sec="start"><h3>Startseite</h3>
        <div class="pcard pad">
          <label class="fld"><span>Hintergrund</span>${seg('background', [['lumen', 'Lumen-Glow'], ['aurora', 'Aurora'], ['plain', 'Schlicht'], ['image', 'Bild']])}</label>
          <label class="fld" ${s.background === 'image' ? '' : 'hidden'} id="bgImgFld"><span>Bild-URL</span><input class="pin" id="bgImg" value="${esc(s.bgImage)}" placeholder="https://… .jpg"></label>
        </div>
        <div class="pcard" style="margin-top:10px">${sw('showClock', 'Uhr und Begrüssung')}${sw('showTiles', 'Schnellzugriff', 'Lesezeichen mit „Schnellzugriff“ – sonst die ersten Lesezeichen')}${sw('showNews', 'News anzeigen')}${sw('restoreSession', 'Tabs beim Start wiederherstellen')}</div>
      </div>

      <div class="psec" data-sec="news"><h3>News anpassen</h3>
        <div class="pcard pad">
          <label class="fld"><span>Ansicht</span>${seg('newsLayout', [['cards', 'Karten'], ['list', 'Liste']])}</label>
          <label class="fld"><span>Meldungen pro Quelle: <b id="perOut">${s.newsPerFeed}</b></span><input type="range" min="3" max="20" step="1" id="perFeed" value="${s.newsPerFeed}"></label>
        </div>
        <div class="pcard" style="margin-top:10px" id="feedList">${feeds.map((f, i) => `<div class="feed"><div class="lt"><b>${esc(f.name)}</b><small>${esc(f.url)}</small></div><span class="cat">${esc(f.cat || 'Allgemein')}</span><label class="sw"><input type="checkbox" data-feed="${i}" ${f.enabled ? 'checked' : ''}></label><button class="tbtn sm" data-feeddel="${i}" title="Entfernen">${icon('trash')}</button></div>`).join('') || '<p class="note" style="padding:10px 0">Keine Quellen – füge unten welche hinzu.</p>'}</div>
        <div class="pcard pad" style="margin-top:10px">
          <div class="grid2"><label class="fld"><span>Name</span><input class="pin" id="fName" placeholder="z. B. watson"></label><label class="fld"><span>Kategorie</span><input class="pin" id="fCat" placeholder="Schweiz, Tech, Sport …" list="catList"></label></div>
          <datalist id="catList">${[...new Set(feeds.map((f) => f.cat).concat(['Schweiz', 'Welt', 'Tech', 'Sport', 'Wissen', 'Wirtschaft']))].map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
          <label class="fld"><span>RSS- oder Atom-Feed-URL</span><input class="pin" id="fUrl" placeholder="https://…/rss.xml"></label>
          <div class="row"><button class="btn sm primary" id="fAdd">${icon('plus')}Quelle hinzufügen</button><button class="btn sm" id="newsNow">${icon('reload')}Jetzt aktualisieren</button><button class="btn sm" id="feedsReset">Standard</button></div>
          <div class="preset-list">${NEWS.PRESETS.filter((p) => !feeds.some((f) => f.url === p.url)).map((p, i) => `<button data-preset="${i}" title="${esc(p.url)}">${icon('plus')}${esc(p.name)} <span class="muted">· ${esc(p.cat)}</span></button>`).join('')}</div>
        </div>
      </div>

      <div class="psec" data-sec="defaults"><h3>Standard-Apps</h3>
        <div class="pcard pad" id="defBox"><p class="note" style="margin:0">Wird geprüft …</p></div>
      </div>

      <div class="psec" data-sec="passwords"><h3>Passwörter</h3>
        <div class="pcard">${sw('offerPasswords', 'Speichern von Passwörtern anbieten', 'Fragt nach jeder Anmeldung: Speichern, Nie oder Nicht jetzt')}${sw('autofillPasswords', 'Anmeldedaten automatisch vorschlagen', 'Beim Klick in ein Anmeldefeld zeigt Lumen deine gespeicherten Konten')}</div>
        <div class="row" style="margin-top:10px"><button class="btn sm" id="openPw">${icon('key')}Passwörter verwalten</button></div>
      </div>

      <div class="psec" data-sec="lumen"><h3>YouTube &amp; Lumen Player</h3>
        <div class="pcard">${sw('autoLumen', 'YouTube-Links automatisch im Lumen Player öffnen', 'Gilt für Links aus Suche, Lesezeichen und anderen Seiten. Auf youtube.com selbst surfst du normal weiter.')}</div>
        <div class="row" style="margin-top:10px"><button class="btn sm" id="openPlayer">${icon('lumen')}Lumen Player öffnen</button></div>
      </div>

      <div class="psec" data-sec="privacy"><h3>Datenschutz</h3>
        <div class="row"><button class="btn sm" data-clear="history">${icon('clock')}Verlauf löschen</button><button class="btn sm" data-clear="cache">${icon('trash')}Cache leeren</button><button class="btn sm danger" data-clear="cookies">${icon('trash')}Cookies &amp; Websitedaten</button></div>
        <p class="note">„Cookies &amp; Websitedaten“ meldet dich überall ab und setzt gespeicherte Erweiterungs-Einstellungen und Website-Berechtigungen zurück.</p>
      </div>

      <div class="psec" data-sec="system"><h3>System</h3>
        <div class="pcard">${sw('hwAccel', 'Hardwarebeschleunigung', 'Die Grafikkarte zeichnet die Seiten. Bleiben Websites weiss oder flackern sie, schalte das aus. Wirkt nach einem Neustart von Lumen.')}</div>
      </div>

      <div class="psec" data-sec="keys"><h3>Tastenkürzel</h3>
        <div class="kbd-list">
          <span>Neuer Tab / Tab schliessen</span><kbd>Strg+T / Strg+W</kbd><span>Geschlossenen Tab öffnen</span><kbd>Strg+Shift+T</kbd>
          <span>Nächster / vorheriger Tab</span><kbd>Strg+Tab / Strg+Shift+Tab</kbd><span>Adresszeile</span><kbd>Strg+L</kbd>
          <span>Lesezeichen setzen</span><kbd>Strg+D</kbd><span>Auf Seite suchen</span><kbd>Strg+F</kbd>
          <span>Vollbild</span><kbd>F11</kbd><span>Zoom</span><kbd>Strg + / − / 0</kbd>
          <span>Lumen Player</span><kbd>Strg+Shift+Y</kbd><span>Verlauf / Downloads</span><kbd>Strg+H / Strg+J</kbd>
          <span>Entwicklertools</span><kbd>F12</kbd><span>Zurück / Vor</span><kbd>Alt+← / Alt+→</kbd>
        </div>
      </div>
      <div class="psec" data-sec="about"><h3>Über</h3><p class="note" id="aboutTxt"></p></div>`;

    renderDefaults();
    const info = window.__lumenInfo;
    if (info) $('#aboutTxt', body).innerHTML = `Lumen Browser ${esc(info.version)} · Electron ${esc(info.electron)} · Chromium ${esc(info.chrome)}<br>Daten: ${esc(info.userData)}`;

    const fillRange = (el) => el.style.setProperty('--p', (el.value - el.min) / (el.max - el.min) * 100 + '%');
    $$('input[type=range]', body).forEach(fillRange);

    body.onchange = (e) => {
      const el = e.target;
      if (el.dataset.set) {
        settings[el.dataset.set] = el.checked;
        if (el.dataset.set === 'hwAccel') toast('Wird nach einem Neustart von Lumen wirksam');
        saveSettings();
        applySettings();
        if (el.dataset.set === 'showNews' && el.checked) loadNews(false);
      }
      if (el.dataset.feed) {
        settings.feeds[+el.dataset.feed].enabled = el.checked;
        saveSettings();
        loadNews(false);
      }
      if (el.id === 'bgImg') { settings.bgImage = el.value.trim(); saveSettings(); applySettings(); }
    };
    body.oninput = (e) => {
      if (e.target.id === 'accCustom') { settings.accent = e.target.value; saveSettings(); applySettings(); $$('.swatch', body).forEach((x) => x.classList.remove('on')); }
      if (e.target.id === 'perFeed') { settings.newsPerFeed = +e.target.value; $('#perOut', body).textContent = e.target.value; fillRange(e.target); saveSettings(); }
    };
    $('#perFeed', body).onchange = () => loadNews(false);
    body.onclick = async (e) => {
      const t = e.target;
      const lg = t.closest('[data-lang]');
      if (lg) { setLanguage(lg.dataset.lang); return; }
      const eng = t.closest('[data-eng]');
      if (eng) { setEngine(eng.dataset.eng); return; }
      const sg = t.closest('[data-seg] button');
      if (sg) {
        const key = sg.parentElement.dataset.seg;
        settings[key] = sg.dataset.v;
        saveSettings();
        applySettings();
        $$('button', sg.parentElement).forEach((b) => b.classList.toggle('on', b === sg));
        if (key === 'background') $('#bgImgFld', body).hidden = sg.dataset.v !== 'image';
        if (key === 'newsLayout') renderNews();
        return;
      }
      const acc = t.closest('[data-acc]');
      if (acc) { settings.accent = acc.dataset.acc; saveSettings(); applySettings(); $$('.swatch', body).forEach((x) => x.classList.toggle('on', x === acc)); $('#accCustom', body).value = acc.dataset.acc; return; }
      if (t.closest('#ceSave')) {
        const url = $('#ceUrl', body).value.trim();
        if (!/^https?:\/\/.+%s/.test(url)) { toast('Die URL muss mit https:// beginnen und %s enthalten'); return; }
        settings.customEngine = { name: $('#ceName', body).value.trim() || hostOf(url), url };
        settings.engine = 'custom';
        saveSettings();
        renderEngineChips();
        renderPanel();
        toast('Eigene Suche gespeichert und ausgewählt');
        return;
      }
      const del = t.closest('[data-feeddel]');
      if (del) { settings.feeds.splice(+del.dataset.feeddel, 1); saveSettings(); renderPanel(); loadNews(false); return; }
      const pre = t.closest('[data-preset]');
      if (pre) {
        const p = NEWS.PRESETS.filter((x) => !settings.feeds.some((f) => f.url === x.url))[+pre.dataset.preset];
        if (p) { settings.feeds.push({ id: uid(), name: p.name, url: p.url, cat: p.cat, enabled: true }); saveSettings(); renderPanel(); loadNews(false); toast(`${p.name} hinzugefügt`); }
        return;
      }
      if (t.closest('#fAdd')) {
        const url = $('#fUrl', body).value.trim();
        if (!isHttp(url)) { toast('Bitte eine gültige Feed-URL (https://…) eingeben'); return; }
        const btn = t.closest('#fAdd');
        btn.disabled = true;
        try {
          const xml = await L.fetchText(url);
          const items = NEWS.parse(xml, { name: 'Test', cat: 'Test' });
          const titleMatch = /<title[^>]*>(?:<!\[CDATA\[)?([^<\]]+)/i.exec(xml);
          settings.feeds.push({ id: uid(), name: $('#fName', body).value.trim() || (titleMatch ? titleMatch[1].trim() : hostOf(url)), url, cat: $('#fCat', body).value.trim() || 'Allgemein', enabled: true });
          saveSettings();
          renderPanel();
          loadNews(false);
          toast(`Quelle hinzugefügt – ${items.length} Meldungen gefunden`);
        } catch (err) {
          btn.disabled = false;
          toast('Das ist kein lesbarer RSS/Atom-Feed: ' + cleanErr(err));
        }
        return;
      }
      if (t.closest('#newsNow')) { loadNews(true); toast('News werden aktualisiert'); return; }
      if (t.closest('#feedsReset')) { settings.feeds = NEWS.DEFAULT_FEEDS.map((f) => ({ ...f })); saveSettings(); renderPanel(); loadNews(true); return; }
      if (t.closest('#openPlayer')) { closePanel(); openInLumen(null); return; }
      if (t.closest('#openPw')) { openPanel('passwords'); return; }
      if (t.closest('#defSet')) {
        const btn = t.closest('#defSet');
        btn.disabled = true;
        try {
          await L.defaults.register();
          toast('Wähle jetzt in den Windows-Einstellungen „Lumen Browser“ aus');
        } catch (err) { toast('Anmeldung bei Windows fehlgeschlagen: ' + cleanErr(err)); }
        btn.disabled = false;
        renderDefaults();
        return;
      }
      if (t.closest('#defOpen')) { L.defaults.settings(); return; }
      if (t.closest('#defCheck')) { renderDefaults(); return; }
      if (t.closest('#defRemove')) { await L.defaults.unregister(); toast('Lumen ist bei Windows abgemeldet'); renderDefaults(); return; }
      const cl = t.closest('[data-clear]');
      if (cl) {
        const what = cl.dataset.clear;
        const labels = { history: 'Verlauf', cache: 'Cache', cookies: 'Cookies & Websitedaten' };
        openModal({ title: `${labels[what]} löschen?`, body: '<p class="muted" style="margin:0">Das lässt sich nicht rückgängig machen.</p>',
          actions: [{ label: 'Abbrechen' }, { label: 'Löschen', primary: true, fn: () => { L.clearData(what).then(() => { if (what === 'history') hist = []; toast(`${labels[what]} gelöscht`); }); } }] });
      }
    };
  }

  // ---------- Vollbild ----------
  function setAppFs(on) {
    appFs = !!on;
    document.body.classList.toggle('app-fs', appFs);
    document.body.classList.remove('reveal');
    if (!appFs) document.body.classList.remove('html-fs');
    else if (!document.body.classList.contains('html-fs')) toast('Vollbild – F11 zum Beenden, Maus an den oberen Rand für die Leiste');
    setTimeout(() => { fitTabs(); layoutBookmarksBar(); }, 250);
  }
  $('#revealZone').addEventListener('mouseenter', () => { if (appFs) document.body.classList.add('reveal'); });
  $('#chrome').addEventListener('mouseleave', () => {
    if (!appFs || document.activeElement === $('#omniInput') || !$('#menuLayer').hidden) return;
    setTimeout(() => { if (!$('#chrome').matches(':hover')) document.body.classList.remove('reveal'); }, 400);
  });
  $('#omniInput').addEventListener('blur', () => { if (appFs) setTimeout(() => { if (!$('#chrome').matches(':hover')) document.body.classList.remove('reveal'); }, 300); });
  L.on('win:fullscreen', setAppFs);

  // ---------- Knöpfe der Werkzeugleiste ----------
  $('#newTabBtn').onclick = () => createTab();
  $('#backBtn').onclick = goBack;
  $('#fwdBtn').onclick = goFwd;
  $('#reloadBtn').onclick = (e) => { const t = activeTab(); if (t && t.loading && t.ready) t.wv.stop(); else reloadTab(t, e.shiftKey); };
  $('#homeBtn').onclick = () => toNewtab();
  $('#starBtn').onclick = bookmarkActive;
  $('#backBtn').addEventListener('auxclick', (e) => {
    const t = activeTab();
    if (e.button === 1 && t && t.ready && t.wv.canGoBack()) createTab({ url: t.url, afterActive: true });
  });

  // ---------- Tastenkürzel (vom Main-Prozess) ----------
  const CMD = {
    'new-tab': () => createTab(),
    'close-tab': () => closeTab(activeId),
    'reopen-tab': reopenTab,
    'next-tab': () => cycleTab(1),
    'prev-tab': () => cycleTab(-1),
    'focus-omnibox': focusOmni,
    reload: () => reloadTab(activeTab(), false),
    'hard-reload': () => reloadTab(activeTab(), true),
    bookmark: bookmarkActive,
    'toggle-bookmarks-bar': toggleBookmarksBar,
    history: () => openPanel('history'),
    bookmarks: () => openPanel('bookmarks'),
    downloads: () => openPanel('downloads'),
    settings: () => openPanel('settings'),
    passwords: () => openPanel('passwords'),
    find: openFind,
    'find-next': () => { if ($('#findBar').hidden) openFind(); else doFind(false, false); },
    'find-prev': () => { if ($('#findBar').hidden) openFind(); else doFind(false, true); },
    'zoom-in': () => zoom(1),
    'zoom-out': () => zoom(-1),
    'zoom-reset': () => zoom(0),
    back: goBack,
    forward: goFwd,
    home: () => toNewtab(),
    devtools,
    'lumen-player': () => openInLumen(null),
    'open-file': () => openFiles(),
    escape: () => {
      if (!$('#pwBubble').hidden) { hidePwBubble(); return; }
      if (!$('#menuLayer').hidden) { hideMenu(); return; }
      if (!$('#modalWrap').hidden) { closeModal(); return; }
      if (!$('#findBar').hidden) { closeFind(); return; }
      if (panelName) { closePanel(); return; }
      const t = activeTab();
      if (document.body.classList.contains('html-fs') && t && t.ready) { t.wv.executeJavaScript('document.fullscreenElement && document.exitFullscreen()').catch(() => {}); return; }
      if (t && t.loading && t.ready) t.wv.stop();
    }
  };
  L.on('shortcut', (cmd) => {
    if (/^tab-\d$/.test(cmd)) {
      const n = +cmd.slice(4);
      const t = n === 9 ? tabs[tabs.length - 1] : tabs[n - 1];
      if (t) activate(t.id);
      return;
    }
    if (CMD[cmd]) CMD[cmd]();
  });
  L.on('tab:open', (d) => {
    if (!d || !d.url) return;
    if (!d.noLumen && settings.autoLumen && YTP.parse(d.url)) { openInLumen(YTP.parse(d.url)); return; }
    createTab({ url: d.url, active: d.active !== false, afterActive: true });
  });
  L.on('lumen:play', (yt) => openInLumen(yt));
  L.on('lumen:queue', (yt) => openInLumen(yt, { queueOnly: true }));
  L.on('search', (d) => go(searchURL(d.q), { newTab: true, noLumen: true }));

  // Dateien/Links in das Fenster ziehen
  document.addEventListener('dragover', (e) => { if (dragTab == null) e.preventDefault(); });
  document.addEventListener('drop', (e) => {
    if (dragTab != null) return;
    e.preventDefault();
    const files = [...(e.dataTransfer.files || [])].map((f) => L.pathForFile(f)).filter(Boolean);
    if (files.length) { openURLs(files.map(fileURL)); return; }
    const u = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    if (u) go(u.split('\n')[0], { newTab: true });
  });

  // ---------- Sitzung ----------
  const saveSession = debounce(() => {
    L.set('session', {
      tabs: tabs.map((t) => ({ type: t.type, url: t.type === 'web' ? (t.url || t.pending) : '', title: t.title })),
      active: tabs.findIndex((t) => t.id === activeId)
    });
  }, 600);

  function restoreSession(s) {
    if (settings.restoreSession && s && Array.isArray(s.tabs) && s.tabs.length) {
      s.tabs.forEach((x) => {
        if (x.type === 'player') createTab({ type: 'player', active: false, lazy: true });
        else if (x.type === 'web' && x.url) createTab({ url: x.url, title: x.title, active: false, lazy: true });
        else createTab({ active: false });
      });
      const i = Math.max(0, Math.min(s.active || 0, tabs.length - 1));
      activate(tabs[i].id);
    } else {
      createTab();
    }
  }

  // ---------- Start ----------
  async function init() {
    if (L.platform === 'darwin') document.body.classList.add('mac');
    const st = await L.getState();
    settings = { ...DEFAULTS, ...(st.settings || {}) };
    if (!settings.customEngine || typeof settings.customEngine !== 'object') settings.customEngine = { name: '', url: '' };
    if (!Array.isArray(settings.feeds)) settings.feeds = NEWS.DEFAULT_FEEDS.map((f) => ({ ...f }));
    bookmarks = Array.isArray(st.bookmarks) ? st.bookmarks : [];
    L.info().then((i) => { window.__lumenInfo = i; }).catch(() => {});
    applySettings();
    // Ist der zuletzt aktive Tab eine Webseite, kurz auf die Erweiterungen warten (höchstens 2,5 s),
    // damit z. B. Dark Reader oder Werbeblocker-Skripte schon auf der ersten Seite greifen.
    const ss = st.session;
    const firstWeb = settings.restoreSession && ss && Array.isArray(ss.tabs) && ss.tabs[ss.active || 0] && ss.tabs[ss.active || 0].type === 'web';
    if (firstWeb) await L.ext.ready().catch(() => {});
    restoreSession(st.session);
    L.history.get().then((h) => { hist = h || []; }).catch(() => {});
    refreshExtBar();
    L.win.isFullscreen().then((f) => { if (f) setAppFs(true); });
    if (!st.settings) saveSettings();
  }
  init();
})();
