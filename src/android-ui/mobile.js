'use strict';
/* Lumen Browser – Android-Oberfläche
   Diese Seite liegt als eigene WebView über den Tabs. Ist nur die Leiste nötig, wird sie auf
   Leistenhöhe verkleinert (Webseite sichtbar); für Startseite, Vorschläge, Tabs, Menüs und
   Panels deckt sie den Bildschirm ab. Tabs selbst sind native WebViews (MainActivity.kt). */
(() => {
  const A = window.LumenAndroid || new Proxy({}, {
    get: (_, k) => (k === 'get' ? (key) => localStorage.getItem('m:' + key) || ''
      : k === 'set' ? (key, v) => localStorage.setItem('m:' + key, v)
        : k === 'defaultStatus' ? () => '{"supported":false}'
          : k === 'downloadInfo' || k === 'info' ? () => '{}' : () => {})
  });
  const I18N = window.LumenI18n;
  const YTP = window.LumenYTParse;
  const ENGINES = window.LUMEN_ENGINES;
  const NEWS = window.LumenNews;
  const BAR = 58;
  const PLAYER_URL = 'https://player.lumen.local/';
  const PDF_PREFIX = 'https://ui.lumen.local/pdf.html';

  // ---------- Helfer ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (n, cls = '') => `<svg class="i ${cls}"><use href="#i-${n}"/></svg>`;
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };
  const isHttp = (u) => /^https?:\/\//i.test(u || '');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const hashColor = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return `hsl(${Math.abs(h) % 360} 55% 45%)`; };
  const letterIco = (title, url) => `<span class="letter" style="--c:${hashColor(hostOf(url) || title)}">${esc(((title || hostOf(url) || '?').trim()[0] || '?').toUpperCase())}</span>`;
  const favImg = (src, title, url) => (/^(https?:|data:image\/)/.test(src || '') ? `<img src="${esc(src)}" alt="" data-fallback="${esc(title || '')}" data-url="${esc(url || '')}">` : letterIco(title, url));
  const T = (s) => I18N.t(s);
  const LOC = () => I18N.locale();
  const load = (k, d) => { try { const v = A.get(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } };
  const store = (k, v) => { try { A.set(k, JSON.stringify(v)); } catch (_) { /* egal */ } };
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName === 'IMG' && img.dataset && 'fallback' in img.dataset) img.outerHTML = letterIco(img.dataset.fallback, img.dataset.url);
  }, true);

  // ---------- Brücke ----------
  let seq = 0;
  const pend = new Map();
  window.__lumenReply = (id, json) => { const f = pend.get(id); if (!f) return; pend.delete(id); let r = null; try { r = JSON.parse(json); } catch (_) { /* leer */ } f(r); };
  const acall = (m, ...a) => new Promise((res) => { const id = ++seq; pend.set(id, res); A[m](id, ...a); });
  const handlers = {};
  window.__lumenEvt = (name, json) => { let d = null; try { d = JSON.parse(json); } catch (_) { d = json; } (handlers[name] || (() => {}))(d); };
  const on = (n, f) => { handlers[n] = f; };
  const fetchText = (url) => acall('fetchText', url).then((r) => (r && r.ok ? r.text : Promise.reject(new Error((r && r.error) || 'Fehler'))));

  // ---------- Zustand ----------
  const DEFAULTS = {
    lang: 'de', engine: 'google', customEngine: { name: '', url: '' }, suggestions: true,
    accent: '#ff4d2e', theme: 'dark', restoreSession: true, autoLumen: false,
    background: 'lumen', bgImage: '', showClock: true, showTiles: true, showNews: true,
    newsLayout: 'cards', newsPerFeed: 6, newsCat: 'Alle', feeds: null
  };
  let settings = { ...DEFAULTS, ...load('settings', {}) };
  if (!settings.customEngine || typeof settings.customEngine !== 'object') settings.customEngine = { name: '', url: '' };
  if (!Array.isArray(settings.feeds)) settings.feeds = NEWS.DEFAULT_FEEDS.map((f) => ({ ...f }));
  let bookmarks = load('bookmarks', []);
  let hist = load('history', []);
  let downloads = load('downloads', []);
  const tabs = [];
  let activeId = null;
  let tabSeq = 0;
  let view = 'newtab';
  let prevView = 'none';
  let panelName = null;
  let findMode = false;

  const saveSettings = debounce(() => store('settings', settings), 250);
  const saveBookmarks = () => store('bookmarks', bookmarks);
  const saveHistory = debounce(() => store('history', hist), 800);
  const getTab = (id) => tabs.find((t) => t.id === id);
  const activeTab = () => getTab(activeId);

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
  const engineList = () => Object.keys(ENGINES).map((k) => engine(k)).concat(/%s/.test((settings.customEngine || {}).url || '') ? [engine('custom')] : []);
  const searchURL = (q, key) => engine(key).url.replace('%s', encodeURIComponent(q));
  const engIco = (e) => `<span class="eng-ico" style="--c:${e.color}"><b>${esc(e.letter)}</b>${e.domain ? `<img src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(e.domain)}&sz=64" alt="" onerror="this.remove()">` : ''}</span>`;
  function setEngine(k) {
    settings.engine = k;
    saveSettings();
    renderEngines();
    toast(`Suche jetzt mit ${engine().name}`);
  }

  function resolveInput(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    if (/^lumen:\/\//i.test(s)) return s.toLowerCase();
    if (/^(https?|about|data|content|view-source):/i.test(s)) return s;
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

  // ---------- Darstellung ----------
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
    const light = settings.theme === 'light' || (settings.theme === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
    root.dataset.theme = light ? 'light' : 'dark';
    const acc = /^#[\da-f]{6}$/i.test(settings.accent) ? settings.accent : DEFAULTS.accent;
    const l = luminance(acc);
    root.style.setProperty('--acc', acc);
    root.style.setProperty('--accInk', (l + 0.05) / 0.06 > 1.05 / (l + 0.05) ? '#1c0904' : '#ffffff');
    root.style.setProperty('--accSoft', hexA(acc, 0.18));
    I18N.setLang(settings.lang);
    A.setOption('lang', settings.lang);
    A.setOption('autoLumen', String(!!settings.autoLumen));
    A.barColor(light ? '#e9e8e4' : '#09090b', light);
    renderEngines();
    if (view === 'newtab') renderNewtab();
  }
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (settings.theme === 'system') applySettings(); });

  // ---------- Ansichten & Layout ----------
  const baseView = () => { const t = activeTab(); return t && t.type === 'newtab' ? 'newtab' : 'none'; };
  function layout() {
    const full = view !== 'none' || !$('#sheetWrap').hidden || !$('#modalWrap').hidden;
    A.layout(full, BAR);
  }
  function setView(v) {
    if (v !== 'sug') prevView = v;
    view = v;
    ['sugView', 'newtab', 'tabsView', 'panel'].forEach((id) => $('#' + id).classList.toggle('show',
      (id === 'sugView' && v === 'sug') || (id === 'newtab' && v === 'newtab') || (id === 'tabsView' && v === 'tabs') || (id === 'panel' && v === 'panel')));
    if (v === 'newtab') renderNewtab();
    if (v === 'tabs') renderTabGrid();
    layout();
  }

  // ---------- Tabs ----------
  function createTab(o = {}) {
    const type = o.type || (o.url || o.native ? 'web' : 'newtab');
    const t = {
      id: o.id || ++tabSeq, type,
      url: type === 'player' ? (o.url || PLAYER_URL) : (o.url || ''),
      title: o.title || (type === 'player' ? 'Lumen Player' : type === 'newtab' ? 'Neuer Tab' : hostOf(o.url) || 'Lädt …'),
      favicon: null, loading: false, progress: 0, canBack: false, canFwd: false, desktop: false,
      made: !!o.native, runQueue: []
    };
    const a = tabs.findIndex((x) => x.id === activeId);
    tabs.splice(a >= 0 ? a + 1 : tabs.length, 0, t);
    if (type !== 'newtab' && !o.native && !o.lazy) { A.tabCreate(t.id, t.url); t.made = true; }
    if (o.active !== false) activate(t.id); else { updateBar(); saveSession(); }
    return t;
  }
  function activate(id) {
    const t = getTab(id);
    if (!t) return;
    activeId = id;
    if (t.type !== 'newtab' && !t.made) { A.tabCreate(t.id, t.url); t.made = true; }
    A.tabShow(t.type === 'newtab' ? -1 : t.id);
    closeFind();
    setView(t.type === 'newtab' ? 'newtab' : 'none');
    updateBar();
    saveSession();
  }
  function closeTab(id) {
    const i = tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const t = tabs[i];
    if (t.made) A.tabClose(id);
    tabs.splice(i, 1);
    if (!tabs.length) { createTab({ active: true }); return; }
    if (activeId === id) activate(tabs[Math.min(i, tabs.length - 1)].id);
    else { updateBar(); if (view === 'tabs') renderTabGrid(); }
    saveSession();
  }
  function toNewtab(t = activeTab()) {
    if (!t) return;
    if (t.made) A.tabClose(t.id);
    Object.assign(t, { type: 'newtab', url: '', title: 'Neuer Tab', favicon: null, made: false, loading: false, canBack: false, canFwd: false });
    activate(t.id);
  }

  function go(raw, o = {}) {
    const url = resolveInput(raw);
    if (!url) return;
    if (url.startsWith('lumen://')) {
      const n = url.slice(8).replace(/\/+$/, '');
      if (n === 'player') openInLumen(null);
      else if (['bookmarks', 'history', 'downloads', 'settings'].includes(n)) openPanel(n);
      else if (o.newTab) createTab(); else toNewtab();
      return;
    }
    if (!o.noLumen && settings.autoLumen) {
      const yt = YTP.parse(url);
      if (yt) { openInLumen(yt); return; }
    }
    const cur = activeTab();
    if (o.newTab && !(cur && cur.type === 'newtab' && o.reuseNewtab !== false)) { createTab({ url, active: o.active !== false }); return; }
    const t = cur;
    if (!t) { createTab({ url }); return; }
    if (t.type !== 'web') {
      if (t.made) A.tabClose(t.id);
      Object.assign(t, { type: 'web', url, title: hostOf(url) || 'Lädt …', favicon: null, made: false });
      activate(t.id);
      return;
    }
    t.url = url;
    A.tabLoad(t.id, url);
    setView('none');
    updateBar();
  }

  // Ereignisse aus den Tabs
  const recordHistory = debounce((t) => {
    if (!isHttp(t.url) || t.type !== 'web') return;
    const top = hist[0];
    if (top && top.url === t.url) { top.title = t.title || top.title; top.time = Date.now(); }
    else hist.unshift({ url: t.url, title: t.title, time: Date.now() });
    if (hist.length > 1000) hist.length = 1000;
    saveHistory();
  }, 700);

  on('tab', (d) => {
    const t = getTab(d.id);
    if (!t) return;
    const urlChanged = d.url && d.url !== t.url;
    ['url', 'title', 'loading', 'progress', 'canBack', 'canFwd', 'favicon', 'desktop'].forEach((k) => { if (d[k] !== undefined && !(k === 'url' && !d[k])) t[k] = d[k]; });
    if (urlChanged && t.type === 'web' && !d.favicon) t.favicon = null;
    if (d.loading === false && t.runQueue.length) { const q = t.runQueue; t.runQueue = []; q.forEach((c) => A.tabEval(t.id, c)); }
    if (t.type === 'web' && (urlChanged || d.title)) recordHistory(t);
    if (t.id === activeId) updateBar();
    if (view === 'tabs') renderTabGrid();
    saveSession();
  });
  on('tab-created', (d) => createTab({ id: d.id, native: true, active: d.active !== false }));
  on('tab-close', (d) => closeTab(d.id));
  on('open-url', (d) => {
    let text = String(d.url || '');
    if (d.search) { const m = /(https?:\/\/\S+)/.exec(text); if (m) text = m[1]; }
    go(text, { newTab: d.newTab !== false, noLumen: !!d.noLumen });
  });
  on('lumen', (d) => { const yt = YTP.parse(d.url); if (yt) openInLumen(yt); else go(d.url, { noLumen: true }); });
  on('context', (d) => contextSheet(d));
  on('find', (d) => { $('#findCount').textContent = d.total ? `${d.active}/${d.total}` : T('Keine Treffer'); });
  on('download', (d) => {
    downloads.unshift(d);
    if (downloads.length > 100) downloads.length = 100;
    store('downloads', downloads);
    toast(`Download gestartet: ${d.name}`, { label: 'Anzeigen', fn: () => openPanel('downloads') });
  });
  on('default', () => { if (panelName === 'settings') renderDefault(); });

  // ---------- Leiste ----------
  const isPdfView = (u) => String(u || '').startsWith(PDF_PREFIX);
  function displayText(t) {
    if (!t || t.type === 'newtab') return '';
    if (t.type === 'player') return 'Lumen Player';
    if (isPdfView(t.url)) { try { return 'PDF · ' + new URL(t.url).searchParams.get('name'); } catch (_) { return 'PDF'; } }
    if (/^content:/.test(t.url)) return t.title || T('Lokale Datei');
    return hostOf(t.url) || t.url;
  }
  function updateBar() {
    const t = activeTab();
    $('#tabCount').textContent = tabs.length > 99 ? ':D' : tabs.length;
    if (!t) return;
    const addr = $('#addr');
    if (document.activeElement !== addr) addr.value = displayText(t);
    const sec = $('#sec');
    if (t.type === 'player') sec.innerHTML = icon('lumen');
    else if (isPdfView(t.url) || /^content:/.test(t.url)) sec.innerHTML = icon('file');
    else if (/^https:/.test(t.url)) sec.innerHTML = icon('lock');
    else if (/^http:/.test(t.url)) sec.innerHTML = icon('warn', 'warn');
    else sec.innerHTML = '';
    $('#ytBtn').hidden = !(t.type === 'web' && YTP.parse(t.url));
    const p = $('#prog');
    p.classList.toggle('on', !!t.loading && t.type !== 'newtab');
    p.style.width = (t.loading ? Math.max(8, t.progress || 0) : 100) + '%';
  }

  // Vorschläge
  let sugSeq = 0;
  let sugItems = [];
  function localMatches(q) {
    const s = q.toLowerCase();
    const out = [];
    const seen = new Set();
    const add = (kind, it) => { if (seen.has(it.url) || out.length >= 4) return; seen.add(it.url); out.push({ kind, label: it.title || it.url, sub: hostOf(it.url), value: it.url }); };
    bookmarks.forEach((b) => { if ((b.title || '').toLowerCase().includes(s) || b.url.toLowerCase().includes(s)) add('star', b); });
    for (const h of hist) { if (out.length >= 4) break; if ((h.title || '').toLowerCase().includes(s) || h.url.toLowerCase().includes(s)) add('clock', h); }
    return out;
  }
  function renderSug() {
    $('#sugList').innerHTML = sugItems.map((it, i) => `<div class="sg" data-i="${i}">${icon(it.kind)}<div class="t" data-noi18n><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</div>${it.kind === 'search' ? `<button class="fill" data-fill="${i}" aria-label="Übernehmen">${icon('up')}</button>` : ''}</div>`).join('');
  }
  const updateSug = debounce(async () => {
    const q = $('#addr').value.trim();
    const my = ++sugSeq;
    if (!q) { sugItems = []; renderSug(); return; }
    const looksUrl = !/\s/.test(q) && /\.[a-z]{2,}|^localhost|:\/\//i.test(q);
    sugItems = [{ kind: looksUrl ? 'globe' : 'search', label: q, sub: looksUrl ? T('Öffnen') : engine().name, value: q }].concat(localMatches(q));
    renderSug();
    if (!settings.suggestions || looksUrl) return;
    const r = await acall('suggest', q, settings.engine).catch(() => null);
    if (my !== sugSeq || !r) return;
    const seen = new Set(sugItems.map((x) => String(x.label).toLowerCase()));
    (r.items || []).filter((s) => !seen.has(s.toLowerCase())).slice(0, 6).forEach((s) => sugItems.push({ kind: 'search', label: s, value: s }));
    renderSug();
  }, 120);
  const addr = $('#addr');
  addr.addEventListener('focus', () => {
    const t = activeTab();
    if (t && t.type === 'web' && t.url) addr.value = t.url;
    $('#clearBtn').hidden = !addr.value;
    if (view !== 'sug') { prevView = view; view = 'sug'; $$('.view').forEach((v) => v.classList.toggle('show', v.id === 'sugView')); layout(); }
    setTimeout(() => addr.select(), 0);
    updateSug();
  });
  addr.addEventListener('input', () => { $('#clearBtn').hidden = !addr.value; updateSug(); });
  addr.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); const v = addr.value; addr.blur(); leaveSug(); go(v); }
  });
  addr.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== addr && view === 'sug') leaveSug(); }, 150));
  function leaveSug() {
    $('#clearBtn').hidden = true;
    sugSeq++;
    setView(prevView === 'sug' ? baseView() : prevView);
    updateBar();
  }
  $('#clearBtn').addEventListener('mousedown', (e) => { e.preventDefault(); addr.value = ''; $('#clearBtn').hidden = true; updateSug(); });
  $('#sugList').addEventListener('mousedown', (e) => e.preventDefault());
  $('#sugList').addEventListener('click', (e) => {
    const f = e.target.closest('[data-fill]');
    if (f) { addr.value = sugItems[+f.dataset.fill].label + ' '; updateSug(); addr.focus(); return; }
    const el = e.target.closest('.sg');
    if (!el) return;
    const it = sugItems[+el.dataset.i];
    addr.blur();
    leaveSug();
    go(it.value);
  });
  $('#sugEngines').addEventListener('mousedown', (e) => e.preventDefault());
  $('#sugEngines').addEventListener('click', (e) => { const b = e.target.closest('.eng-pill'); if (b) { setEngine(b.dataset.k); updateSug(); } });

  function renderEngines() {
    const e = engine();
    const pills = engineList().map((x) => `<button class="eng-pill ${x.key === e.key ? 'on' : ''}" data-k="${x.key}">${engIco(x)}${esc(x.name)}</button>`).join('');
    $('#sugEngines').innerHTML = pills;
    $('#ntEngines').innerHTML = pills;
    $('#ntEngine').innerHTML = engIco(e);
    $('#ntPh').textContent = `Mit ${e.name} suchen oder Adresse eingeben`;
  }

  // Knöpfe der Leiste
  $('#homeBtn').onclick = () => { const t = activeTab(); if (t && t.type === 'newtab') { setView('newtab'); $('#newtab').scrollTop = 0; } else toNewtab(); };
  $('#tabsBtn').onclick = () => setView(view === 'tabs' ? baseView() : 'tabs');
  $('#menuBtn').onclick = () => mainMenu();
  $('#ytBtn').onclick = () => {
    const t = activeTab();
    const yt = t && YTP.parse(t.url);
    if (!yt) return;
    A.tabEval(t.id, 'document.querySelectorAll("video").forEach(v=>v.pause())');
    openInLumen(yt);
  };

  // ---------- Startseite ----------
  (function buildRing() {
    let s = '';
    for (let i = 0; i < 24; i++) s += `<line x1="120" y1="10" x2="120" y2="22" opacity=".9" transform="rotate(${i * 15} 120 120)"/><line x1="120" y1="10" x2="120" y2="16" opacity=".5" transform="rotate(${i * 15 + 7.5} 120 120)"/>`;
    $('#ntRing').innerHTML = s;
  })();
  function tickClock() {
    const d = new Date();
    $('#ntTime').textContent = d.toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' });
    $('#ntDate').textContent = d.toLocaleDateString(LOC(), { weekday: 'long', day: 'numeric', month: 'long' });
    const h = d.getHours();
    $('#ntGreet').textContent = h < 5 ? 'Gute Nacht' : h < 11 ? 'Guten Morgen' : h < 14 ? 'Schönen Mittag' : h < 18 ? 'Guten Nachmittag' : h < 22 ? 'Guten Abend' : 'Gute Nacht';
  }
  setInterval(() => { if (view === 'newtab') tickClock(); }, 10000);
  function renderNewtab() {
    const nt = $('#newtab');
    const bg = settings.background === 'image' && !isHttp(settings.bgImage) ? 'lumen' : settings.background;
    nt.className = 'view show bg-' + bg + (settings.showClock ? '' : ' no-clock') + (settings.showTiles ? '' : ' no-tiles') + (settings.showNews ? '' : ' no-news') + ' layout-' + settings.newsLayout;
    $('.nt-bg', nt).style.backgroundImage = bg === 'image' ? `url("${settings.bgImage.replace(/"/g, '%22')}")` : '';
    tickClock();
    renderTiles();
    if (settings.showNews) { if (!news.loadedAt || Date.now() - news.loadedAt > 15 * 60 * 1000) loadNews(false); else renderNews(); }
  }
  function renderTiles() {
    const quick = bookmarks.filter((b) => b.quick);
    const list = (quick.length ? quick : bookmarks).slice(0, 7);
    $('#ntTiles').innerHTML = list.map((b) => `<button class="tile" data-id="${b.id}"><div class="tic">${favImg(b.favicon, b.title, b.url)}</div><span data-noi18n>${esc(b.title)}</span></button>`).join('') +
      `<button class="tile add" id="tileAdd"><div class="tic">${icon('plus')}</div><span>Hinzufügen</span></button>`;
  }
  $('#ntSearch').onclick = () => addr.focus();
  $('#ntEngines').onclick = (e) => { const b = e.target.closest('.eng-pill'); if (b) setEngine(b.dataset.k); };
  $('#ntTiles').addEventListener('click', (e) => {
    if (e.target.closest('#tileAdd')) { editBookmark({ id: uid(), title: '', url: '', quick: true, created: Date.now() }, true); return; }
    const el = e.target.closest('.tile');
    const b = el && bookmarks.find((x) => x.id === el.dataset.id);
    if (b) go(b.url);
  });
  $('#ntTiles').addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.tile');
    const b = el && bookmarks.find((x) => x.id === el.dataset.id);
    if (!b) return;
    e.preventDefault();
    bookmarkSheet(b);
  });

  // News
  const news = { items: [], errors: [], loading: false, loadedAt: 0 };
  async function loadNews(force) {
    if (news.loading) return;
    news.loading = true;
    renderNews();
    const r = await NEWS.load(settings.feeds.filter((f) => f.enabled), fetchText, { force, perFeed: settings.newsPerFeed }).catch(() => ({ items: [], errors: [] }));
    Object.assign(news, r, { loading: false, loadedAt: Date.now() });
    renderNews();
  }
  function renderNews() {
    const feeds = settings.feeds.filter((f) => f.enabled);
    const cats = ['Alle', ...new Set(feeds.map((f) => f.cat || 'Allgemein'))];
    if (!cats.includes(settings.newsCat)) settings.newsCat = 'Alle';
    $('#newsCats').innerHTML = cats.map((c) => `<button class="${c === settings.newsCat ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
    $('#newsRefresh').innerHTML = news.loading ? '<i class="spin"></i>' : icon('reload');
    const grid = $('#newsGrid');
    if (news.loading && !news.items.length) { grid.innerHTML = '<div class="skel"></div>'.repeat(5); $('#newsInfo').textContent = ''; return; }
    if (!feeds.length) { grid.innerHTML = '<div class="empty"><b>Keine Quellen aktiv</b>Füge unter „Anpassen“ deine Lieblings-News hinzu.</div>'; return; }
    const items = news.items.filter((it) => settings.newsCat === 'Alle' || it.cat === settings.newsCat).slice(0, 30);
    if (!items.length) {
      grid.innerHTML = `<div class="empty"><b>Gerade keine Schlagzeilen</b>${news.errors.length ? 'Die Quellen sind nicht erreichbar – bist du online?' : 'Versuche es gleich noch einmal.'}</div>`;
    } else {
      let feat = false;
      grid.innerHTML = items.map((it) => {
        const f = !feat && it.img && settings.newsLayout === 'cards';
        if (f) feat = true;
        return `<article class="card ${f ? 'feat' : ''} ${it.img ? '' : 'noimg'}" data-url="${esc(it.link)}">
          <div class="ci">${it.img ? `<img src="${esc(it.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div>
          <div class="cb"><div class="cm"><b data-noi18n>${esc(it.source)}</b><span>${esc(NEWS.ago(it.date))}</span></div><h3 data-noi18n>${esc(it.title)}</h3>${f && it.summary ? `<p data-noi18n>${esc(it.summary)}</p>` : ''}</div></article>`;
      }).join('');
      $$('.ci img', grid).forEach((img) => { img.onerror = () => img.closest('.card').classList.add('noimg'); });
    }
    const errs = news.errors.length;
    $('#newsInfo').textContent = errs ? `${errs} Quelle${errs > 1 ? 'n' : ''} nicht erreichbar` : '';
  }
  $('#newsCats').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; settings.newsCat = b.dataset.c; saveSettings(); renderNews(); };
  $('#newsRefresh').onclick = () => loadNews(true);
  $('#newsCustomize').onclick = () => openPanel('settings', 'news');
  $('#newsGrid').addEventListener('click', (e) => { const c = e.target.closest('.card[data-url]'); if (c) go(c.dataset.url, { newTab: true }); });

  // ---------- Tab-Übersicht ----------
  function renderTabGrid() {
    $('#tabsTitle').textContent = T('Tabs') + ' · ' + tabs.length;
    $('#tabGrid').innerHTML = tabs.map((t) => {
      const name = t.type === 'newtab' ? T('Neuer Tab') : t.type === 'player' ? 'Lumen Player' : (t.title || hostOf(t.url) || '…');
      const small = t.favicon ? `<img src="${esc(t.favicon)}" alt="">` : t.type === 'player' ? icon('lumen') : t.type === 'newtab' ? icon('lens') : icon('globe');
      const big = t.type === 'player' ? icon('lumen') : t.type === 'newtab' ? icon('lens') : t.favicon ? `<img src="${esc(t.favicon)}" alt="">` : esc((hostOf(t.url) || '?')[0].toUpperCase());
      const c = t.type === 'web' ? hashColor(hostOf(t.url)) : 'var(--acc)';
      return `<div class="tcard ${t.id === activeId ? 'active' : ''}" data-id="${t.id}" style="--c:${c}">
        <div class="th">${small}<b data-noi18n>${esc(name)}</b><button class="x" data-x="${t.id}" aria-label="Tab schliessen">${icon('x')}</button></div>
        <div class="tb"><span class="big">${big}</span></div>
        <div class="tu" data-noi18n>${esc(t.type === 'web' ? displayText(t) : '')}</div></div>`;
    }).join('');
  }
  $('#tabGrid').addEventListener('click', (e) => {
    const x = e.target.closest('[data-x]');
    if (x) { closeTab(+x.dataset.x); renderTabGrid(); return; }
    const c = e.target.closest('.tcard');
    if (c) activate(+c.dataset.id);
  });
  $('#newTabFab').onclick = () => createTab();
  $('#closeAllBtn').onclick = () => {
    [...tabs].forEach((t) => { if (t.made) A.tabClose(t.id); });
    tabs.length = 0;
    createTab();
    toast('Alle Tabs geschlossen');
  };

  // ---------- Lumen Player ----------
  function openInLumen(yt, o = {}) {
    let t = tabs.find((x) => x.type === 'player');
    const p = new URLSearchParams();
    p.set('lang', settings.lang);
    if (!t) {
      if (yt) {
        if (yt.id) p.set('v', yt.id);
        if (yt.list) p.set('list', yt.list);
        if (yt.t) p.set('t', yt.t);
        if (o.queueOnly) p.set('add', '1');
      }
      createTab({ type: 'player', url: PLAYER_URL + '?' + p, active: !o.queueOnly });
      if (o.queueOnly) toast('Zur Lumen-Warteschlange hinzugefügt');
      return;
    }
    if (!o.queueOnly) activate(t.id);
    else if (!t.made) { A.tabCreate(t.id, t.url); t.made = true; }
    if (yt) {
      const code = `window.LumenYT && LumenYT.${o.queueOnly ? 'add' : 'play'}(${JSON.stringify(yt)})`;
      if (t.loading || !t.made) t.runQueue.push(code); else A.tabEval(t.id, code);
    }
    if (o.queueOnly) toast('Zur Lumen-Warteschlange hinzugefügt');
  }

  // ---------- Lesezeichen ----------
  const normURL = (u) => String(u || '').replace(/#.*$/, '').replace(/\/+$/, '');
  const findBookmark = (url) => { if (!url) return null; const n = normURL(url); return bookmarks.find((b) => normURL(b.url) === n) || null; };
  function refreshBookmarks() {
    if (view === 'newtab') renderTiles();
    if (panelName === 'bookmarks') renderPanel();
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
        <label class="fld"><span>Adresse</span><input class="pin" id="bmU" type="url" value="${esc(b.url)}" placeholder="https://…"></label>
        <label class="chk"><input type="checkbox" id="bmQ" ${b.quick ? 'checked' : ''}> <span>Auf der Startseite im Schnellzugriff zeigen</span></label>`,
      actions: [
        !isNew && { label: 'Entfernen', danger: true, fn: () => removeBookmark(b.id) },
        { label: 'Abbrechen' },
        { label: 'Speichern', primary: true, fn: () => {
          const u = resolveInput($('#bmU').value);
          if (!u || !isHttp(u)) { $('#bmU').focus(); return false; }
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
  function bookmarkSheet(b) {
    showSheet({ head: b.title, sub: b.url, items: [
      { label: 'In neuem Tab öffnen', icon: 'plus', fn: () => go(b.url, { newTab: true }) },
      { label: 'Bearbeiten', icon: 'edit', fn: () => editBookmark(b) },
      { label: b.quick ? 'Aus Schnellzugriff entfernen' : 'Zum Schnellzugriff', icon: 'star', fn: () => { b.quick = !b.quick; saveBookmarks(); refreshBookmarks(); } },
      { label: 'Löschen', icon: 'trash', fn: () => removeBookmark(b.id) }
    ] });
  }

  // ---------- Menü & Aktionen ----------
  function showSheet({ head, sub, icons, items }) {
    const s = $('#sheet');
    s.innerHTML = (head ? `<div class="sh-head" data-noi18n><b>${esc(head)}</b>${esc(sub || '')}</div>` : '') +
      (icons ? `<div class="sh-icons">${icons.map((it, i) => `<button class="ib ${it.on ? 'on' : ''}" data-ic="${i}" ${it.disabled ? 'disabled' : ''} aria-label="${esc(it.label)}">${icon(it.icon)}</button>`).join('')}</div>` : '') +
      items.map((it, i) => `<button class="mi ${it.on ? 'on' : ''}" data-i="${i}" ${it.disabled ? 'disabled' : ''}>${icon(it.icon)}<span>${esc(it.label)}</span>${it.on ? `<span class="mk">${icon('check')}</span>` : it.mk ? `<span class="mk">${esc(it.mk)}</span>` : ''}</button>`).join('');
    s.onclick = (e) => {
      const ic = e.target.closest('[data-ic]');
      const mi = e.target.closest('[data-i]');
      const it = ic ? icons[+ic.dataset.ic] : mi ? items[+mi.dataset.i] : null;
      if (!it) return;
      hideSheet();
      if (it.fn) it.fn();
    };
    $('#sheetWrap').hidden = false;
    layout();
  }
  function hideSheet() { $('#sheetWrap').hidden = true; layout(); }
  $('#sheetWrap').addEventListener('click', (e) => { if (e.target.id === 'sheetWrap') hideSheet(); });

  function mainMenu() {
    const t = activeTab();
    const web = t && t.type === 'web' && t.made;
    const bm = web && findBookmark(t.url);
    showSheet({
      icons: [
        { label: 'Zurück', icon: 'back', disabled: !(web && t.canBack), fn: () => A.tabCmd(t.id, 'back') },
        { label: 'Vorwärts', icon: 'fwd', disabled: !(web && t.canFwd), fn: () => A.tabCmd(t.id, 'forward') },
        { label: t && t.loading ? 'Laden stoppen' : 'Neu laden', icon: t && t.loading ? 'x' : 'reload', disabled: !(t && t.made), fn: () => A.tabCmd(t.id, t.loading ? 'stop' : 'reload') },
        { label: 'Lesezeichen', icon: bm ? 'star-f' : 'star', on: !!bm, disabled: !web, fn: bookmarkActive },
        { label: 'Teilen', icon: 'share', disabled: !(web && isHttp(t.url)), fn: () => A.share(t.url, t.title || '') }
      ],
      items: [
        { label: 'Neuer Tab', icon: 'plus', fn: () => createTab() },
        { label: 'Lumen Player', icon: 'lumen', fn: () => openInLumen(null) },
        web && YTP.parse(t.url) ? { label: 'In Lumen abspielen', icon: 'play', fn: () => $('#ytBtn').click() } : null,
        { label: 'Lesezeichen', icon: 'book', fn: () => openPanel('bookmarks') },
        { label: 'Verlauf', icon: 'clock', fn: () => openPanel('history') },
        { label: 'Downloads', icon: 'download', fn: () => openPanel('downloads') },
        { label: 'Datei öffnen …', icon: 'open', fn: () => A.openFile() },
        { label: 'Auf Seite suchen', icon: 'search', disabled: !web, fn: openFind },
        { label: 'Desktop-Version', icon: 'desktop', on: !!(t && t.desktop), disabled: !web, fn: () => A.tabCmd(t.id, t.desktop ? 'mobile' : 'desktop') },
        { label: settings.lang === 'en' ? 'Deutsch' : 'English', icon: 'globe', mk: settings.lang === 'en' ? 'DE' : 'EN', fn: () => setLanguage(settings.lang === 'en' ? 'de' : 'en') },
        { label: 'Einstellungen', icon: 'gear', fn: () => openPanel('settings') }
      ].filter(Boolean)
    });
  }

  function contextSheet(d) {
    const link = d.link;
    const img = d.img;
    const yt = link && YTP.parse(link);
    const items = [];
    if (link) {
      items.push(
        { label: 'Link in neuem Tab öffnen', icon: 'plus', fn: () => go(link, { newTab: true, noLumen: true, reuseNewtab: false }) },
        { label: 'Link im Hintergrund-Tab öffnen', icon: 'plus', fn: () => { createTab({ url: link, active: false }); toast('Im Hintergrund geöffnet'); } }
      );
      if (yt) items.push({ label: 'Im Lumen Player abspielen', icon: 'lumen', fn: () => openInLumen(yt) }, { label: 'Zur Lumen-Warteschlange hinzufügen', icon: 'play', fn: () => openInLumen(yt, { queueOnly: true }) });
      items.push(
        { label: 'Link-Adresse kopieren', icon: 'copy', fn: () => { A.copy(link); toast('Link kopiert'); } },
        { label: 'Link teilen', icon: 'share', fn: () => A.share(link, '') }
      );
    }
    if (img && isHttp(img)) {
      items.push(
        { label: 'Bild in neuem Tab öffnen', icon: 'image', fn: () => go(img, { newTab: true, noLumen: true, reuseNewtab: false }) },
        { label: 'Bild herunterladen', icon: 'download', fn: () => A.download(img) }
      );
    }
    if (!items.length) return;
    showSheet({ head: link ? hostOf(link) : T('Bild'), sub: link || img, items });
  }

  // Auf Seite suchen
  function openFind() {
    const t = activeTab();
    if (!t || !t.made) return;
    findMode = true;
    $('#barMain').hidden = true;
    $('#barFind').hidden = false;
    $('#findCount').textContent = '';
    $('#findIn').value = '';
    setTimeout(() => $('#findIn').focus(), 50);
  }
  function closeFind() {
    if (!findMode) return;
    findMode = false;
    $('#barMain').hidden = false;
    $('#barFind').hidden = true;
    const t = activeTab();
    if (t && t.made) A.tabCmd(t.id, 'find-clear');
  }
  $('#findIn').addEventListener('input', debounce(() => { const t = activeTab(); if (t) A.tabFind(t.id, $('#findIn').value, 0); }, 200));
  $('#findIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const t = activeTab(); if (t) A.tabFind(t.id, '', 1); } });
  $('#findNext').onclick = () => { const t = activeTab(); if (t) A.tabFind(t.id, '', 1); };
  $('#findPrev').onclick = () => { const t = activeTab(); if (t) A.tabFind(t.id, '', -1); };
  $('#findClose').onclick = closeFind;

  // ---------- Modal & Toast ----------
  function openModal({ title, body, actions = [] }) {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = body;
    const box = $('#modalActions');
    box.innerHTML = actions.map((a, i) => `<button class="btn sm ${a.primary ? 'primary' : ''} ${a.danger ? 'danger' : ''}" data-i="${i}">${esc(a.label)}</button>`).join('');
    box.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const a = actions[+b.dataset.i];
      if (a.fn && a.fn() === false) return;
      closeModal();
    };
    $('#modalWrap').hidden = false;
    layout();
  }
  function closeModal() { $('#modalWrap').hidden = true; layout(); }
  $('#modalWrap').addEventListener('click', (e) => { if (e.target.id === 'modalWrap') closeModal(); });

  let toastT;
  function toast(msg, action) {
    if (view === 'none' && $('#sheetWrap').hidden && $('#modalWrap').hidden) { A.toast(T(msg)); return; }
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button>${esc(action.label)}</button>` : '');
    if (action) el.querySelector('button').onclick = () => { el.classList.remove('on'); action.fn(); };
    el.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.remove('on'), action ? 4500 : 2400);
  }

  // ---------- Panels ----------
  const PANEL_TITLES = { bookmarks: 'Lesezeichen', history: 'Verlauf', downloads: 'Downloads', settings: 'Einstellungen' };
  function openPanel(name, section) {
    panelName = name;
    $('#panelTitle').textContent = PANEL_TITLES[name];
    setView('panel');
    $('#panel').scrollTop = 0;
    renderPanel();
    if (section) { const s = $(`[data-sec="${section}"]`); if (s) s.scrollIntoView(); }
  }
  function closePanel() { panelName = null; setView(baseView()); }
  $('#panelBack').onclick = closePanel;
  function renderPanel() {
    const body = $('#panelBody');
    ({ bookmarks: renderBookmarks, history: renderHistory, downloads: renderDownloads, settings: renderSettings }[panelName] || (() => {}))(body);
  }

  function renderBookmarks(body) {
    const q = ($('#bmQ', body) || {}).value || '';
    body.innerHTML = `<div class="row" style="margin:6px 0 10px;flex-wrap:nowrap"><input class="pin" id="bmQ" type="search" placeholder="Lesezeichen durchsuchen" value="${esc(q)}"><button class="btn" id="bmAdd" aria-label="Hinzufügen">${icon('plus')}</button></div><div id="bmList"></div>`;
    const draw = () => {
      const s = $('#bmQ', body).value.toLowerCase();
      const list = bookmarks.filter((b) => !s || (b.title || '').toLowerCase().includes(s) || b.url.toLowerCase().includes(s));
      $('#bmList', body).innerHTML = list.length ? list.map((b) => `<div class="li" data-id="${b.id}">${favImg(b.favicon, b.title, b.url)}<div class="lt" data-noi18n><b>${esc(b.title)}</b><small>${esc(b.url)}</small></div><button class="ib sm" data-more="${b.id}" aria-label="Mehr">${icon('dots')}</button></div>`).join('')
        : `<div class="empty">${icon('book')}<b>${bookmarks.length ? 'Nichts gefunden' : 'Noch keine Lesezeichen'}</b>${bookmarks.length ? '' : 'Im Menü auf den Stern tippen, um eine Seite zu speichern.'}</div>`;
    };
    draw();
    $('#bmQ', body).oninput = draw;
    $('#bmAdd', body).onclick = () => editBookmark({ id: uid(), title: '', url: '', quick: false, created: Date.now() }, true);
    $('#bmList', body).onclick = (e) => {
      const m = e.target.closest('[data-more]');
      if (m) { const b = bookmarks.find((x) => x.id === m.dataset.more); if (b) bookmarkSheet(b); return; }
      const li = e.target.closest('.li');
      const b = li && bookmarks.find((x) => x.id === li.dataset.id);
      if (b) { panelName = null; go(b.url); }
    };
  }

  function renderHistory(body) {
    body.innerHTML = `<div class="row" style="margin:6px 0 10px;flex-wrap:nowrap"><input class="pin" id="hQ" type="search" placeholder="Verlauf durchsuchen"><button class="btn danger" id="hClear" aria-label="Verlauf löschen">${icon('trash')}</button></div><div id="hList"></div>`;
    const draw = () => {
      const s = $('#hQ', body).value.toLowerCase();
      const list = hist.filter((h) => !s || (h.title || '').toLowerCase().includes(s) || h.url.toLowerCase().includes(s)).slice(0, 300);
      if (!list.length) { $('#hList', body).innerHTML = `<div class="empty">${icon('clock')}<b>${hist.length ? 'Nichts gefunden' : 'Noch kein Verlauf'}</b></div>`; return; }
      const today = new Date().toDateString();
      const yest = new Date(Date.now() - 864e5).toDateString();
      let last = '';
      $('#hList', body).innerHTML = list.map((h) => {
        const d = new Date(h.time);
        const ds = d.toDateString();
        let head = '';
        if (ds !== last) { last = ds; head = `<div class="day">${ds === today ? 'Heute' : ds === yest ? 'Gestern' : d.toLocaleDateString(LOC(), { weekday: 'long', day: 'numeric', month: 'long' })}</div>`; }
        return head + `<div class="li" data-url="${esc(h.url)}">${letterIco(h.title, h.url)}<div class="lt" data-noi18n><b>${esc(h.title || h.url)}</b><small>${esc(hostOf(h.url))} · ${d.toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' })}</small></div><button class="ib sm" data-del="${h.time}" aria-label="Entfernen">${icon('x')}</button></div>`;
      }).join('');
    };
    draw();
    $('#hQ', body).oninput = debounce(draw, 120);
    $('#hClear', body).onclick = () => openModal({
      title: 'Verlauf löschen?', body: '<p class="note" style="margin:0">Der gesamte Browserverlauf wird entfernt. Lesezeichen bleiben erhalten.</p>',
      actions: [{ label: 'Abbrechen' }, { label: 'Verlauf löschen', primary: true, fn: () => { hist = []; store('history', hist); draw(); toast('Verlauf gelöscht'); } }]
    });
    $('#hList', body).onclick = (e) => {
      const del = e.target.closest('[data-del]');
      if (del) { hist = hist.filter((h) => h.time !== +del.dataset.del); saveHistory(); draw(); return; }
      const li = e.target.closest('.li');
      if (li) { panelName = null; go(li.dataset.url, { noLumen: true }); }
    };
  }

  function renderDownloads(body) {
    if (!downloads.length) { body.innerHTML = `<div class="empty" style="margin-top:10px">${icon('download')}<b>Noch keine Downloads</b>Heruntergeladene Dateien erscheinen hier.</div>`; return; }
    let info = {};
    try { info = JSON.parse(A.downloadInfo(JSON.stringify(downloads.map((d) => String(d.id))))) || {}; } catch (_) { info = {}; }
    const ST = { progressing: 'Lädt', paused: 'Pausiert', completed: 'Fertig', failed: 'Fehlgeschlagen' };
    const fmt = (b) => (b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
    body.innerHTML = downloads.map((d) => {
      const s = info[String(d.id)] || { state: 'completed' };
      const p = s.total > 0 ? Math.round(s.received / s.total * 100) : 0;
      return `<div class="li" data-id="${esc(d.id)}">${icon(/pdf/i.test(d.mime || d.name) ? 'file' : 'download')}<div class="lt"><b data-noi18n>${esc(d.name)}</b><small>${ST[s.state] || s.state}${s.total > 0 ? ' · ' + fmt(s.total) : ''} · <span data-noi18n>${esc(hostOf(d.url))}</span></small>${s.state === 'progressing' ? `<div class="dlbar"><i style="width:${p}%"></i></div>` : ''}</div></div>`;
    }).join('') + '<p class="note">Dateien liegen im Ordner „Download“ deines Handys.</p>';
    body.onclick = (e) => { const li = e.target.closest('.li[data-id]'); if (li) A.openDownload(li.dataset.id); };
    if (Object.values(info).some((s) => s.state === 'progressing')) setTimeout(() => { if (panelName === 'downloads') renderPanel(); }, 1500);
  }

  // Einstellungen
  const ACCENTS = [['#ff4d2e', 'Signalrot'], ['#ffb02e', 'Bernstein'], ['#8b5cf6', 'Violett'], ['#2ea7ff', 'Ozean'], ['#21c79a', 'Mint'], ['#ff4d8d', 'Rosa'], ['#e8e6e3', 'Kreide']];
  function setLanguage(l) {
    settings.lang = l === 'en' ? 'en' : 'de';
    saveSettings();
    applySettings();
    updateBar();
    renderNews();
    if (panelName) renderPanel();
    tabs.filter((t) => t.type === 'player' && t.made).forEach((t) => A.tabEval(t.id, `window.LumenI18n && LumenI18n.setLang(${JSON.stringify(settings.lang)}); try { localStorage.setItem('lumenyt:lang', ${JSON.stringify(JSON.stringify(settings.lang))}); } catch (e) {}`));
    toast(settings.lang === 'en' ? 'Lumen is now in English' : 'Lumen ist jetzt auf Deutsch');
  }
  function renderDefault() {
    const box = $('#defBox');
    if (!box) return;
    let s = {};
    try { s = JSON.parse(A.defaultStatus()) || {}; } catch (_) { s = {}; }
    if (!s.supported) { box.innerHTML = '<p class="note" style="margin:0">Auf diesem Gerät nicht verfügbar.</p>'; return; }
    box.innerHTML = `<div class="row" style="justify-content:space-between;flex-wrap:nowrap"><div><b>Standardbrowser</b><p class="note" style="margin:2px 0 0">Links aus anderen Apps öffnen in Lumen</p></div><span class="defstate ${s.browser ? 'ok' : ''}">${s.browser ? icon('check') + 'Lumen' : 'Andere App'}</span></div>
      ${s.browser ? '' : `<button class="btn primary" id="defSet" style="width:100%;margin-top:12px">${icon('star')}Als Standardbrowser festlegen</button>`}
      <p class="note">PDFs: Beim Öffnen einer PDF „Lumen Browser“ und „Immer“ wählen.</p>`;
  }
  function renderSettings(body) {
    const s = settings;
    const sw = (key, label, sub) => `<label class="sw"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><input type="checkbox" data-set="${key}" ${s[key] ? 'checked' : ''}></label>`;
    const seg = (key, opts) => `<div class="seg" data-seg="${key}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(s[key]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const info = (() => { try { return JSON.parse(A.info()) || {}; } catch (_) { return {}; } })();
    body.innerHTML = `
      <div class="psec"><h3>Sprache / Language</h3><div class="seg" data-noi18n><button data-lang="de" class="${s.lang !== 'en' ? 'on' : ''}">Deutsch</button><button data-lang="en" class="${s.lang === 'en' ? 'on' : ''}">English</button></div></div>
      <div class="psec" data-sec="default"><h3>Standard-Apps</h3><div class="pcard pad" id="defBox"></div></div>
      <div class="psec"><h3>Suche</h3>
        <div class="eng-grid">${engineList().map((e) => `<button class="eng-opt ${e.key === s.engine ? 'on' : ''}" data-eng="${e.key}">${engIco(e)}<span data-noi18n>${esc(e.name)}</span></button>`).join('')}</div>
        <div class="pcard pad" style="margin-top:10px">
          <label class="fld"><span>Eigene Suchmaschine – Name</span><input class="pin" id="ceName" value="${esc(s.customEngine.name)}" placeholder="z. B. Kagi"></label>
          <label class="fld"><span>Such-URL mit %s</span><input class="pin" id="ceUrl" type="url" value="${esc(s.customEngine.url)}" placeholder="https://kagi.com/search?q=%s"></label>
          <button class="btn sm" id="ceSave">${icon('check')}Eigene Suche speichern</button>
        </div>
        <div class="pcard" style="margin-top:10px">${sw('suggestions', 'Suchvorschläge anzeigen')}</div>
      </div>
      <div class="psec"><h3>Darstellung</h3>
        <div class="pcard pad">
          <label class="fld"><span>Design</span>${seg('theme', [['dark', 'Dunkel'], ['light', 'Hell'], ['system', 'System']])}</label>
          <label class="fld"><span>Akzentfarbe</span><div class="swatches">${ACCENTS.map(([c, n]) => `<button class="swatch ${c === s.accent ? 'on' : ''}" style="--c:${c}" data-acc="${c}" aria-label="${n}"></button>`).join('')}</div></label>
        </div>
      </div>
      <div class="psec"><h3>Startseite</h3>
        <div class="pcard pad"><label class="fld"><span>Hintergrund</span>${seg('background', [['lumen', 'Lumen-Glow'], ['aurora', 'Aurora'], ['plain', 'Schlicht'], ['image', 'Bild']])}</label>
          <label class="fld" id="bgImgFld" ${s.background === 'image' ? '' : 'hidden'}><span>Bild-URL</span><input class="pin" id="bgImg" type="url" value="${esc(s.bgImage)}" placeholder="https://… .jpg"></label></div>
        <div class="pcard" style="margin-top:10px">${sw('showClock', 'Uhr und Begrüssung')}${sw('showTiles', 'Schnellzugriff')}${sw('showNews', 'News anzeigen')}${sw('restoreSession', 'Tabs beim Start wiederherstellen')}</div>
      </div>
      <div class="psec" data-sec="news"><h3>News anpassen</h3>
        <div class="pcard pad">
          <label class="fld"><span>Ansicht</span>${seg('newsLayout', [['cards', 'Karten'], ['list', 'Liste']])}</label>
          <label class="fld"><span>Meldungen pro Quelle: <b id="perOut">${s.newsPerFeed}</b></span><input type="range" min="3" max="15" step="1" id="perFeed" value="${s.newsPerFeed}"></label>
        </div>
        <div class="pcard" style="margin-top:10px">${s.feeds.map((f, i) => `<div class="feed"><div class="lt" data-noi18n><b>${esc(f.name)}</b><small>${esc(f.cat || '')} · ${esc(hostOf(f.url))}</small></div><label class="sw"><input type="checkbox" data-feed="${i}" ${f.enabled ? 'checked' : ''}></label><button class="ib sm" data-feeddel="${i}" aria-label="Entfernen">${icon('trash')}</button></div>`).join('') || '<p class="note" style="padding:10px 0">Keine Quellen – füge unten welche hinzu.</p>'}</div>
        <div class="pcard pad" style="margin-top:10px">
          <label class="fld"><span>Name</span><input class="pin" id="fName" placeholder="z. B. watson"></label>
          <label class="fld"><span>Kategorie</span><input class="pin" id="fCat" placeholder="Schweiz, Tech, Sport …"></label>
          <label class="fld"><span>RSS- oder Atom-Feed-URL</span><input class="pin" id="fUrl" type="url" placeholder="https://…/rss.xml"></label>
          <div class="row"><button class="btn sm primary" id="fAdd">${icon('plus')}Quelle hinzufügen</button><button class="btn sm" id="feedsReset">Standard</button></div>
          <div class="presets">${NEWS.PRESETS.filter((p) => !s.feeds.some((f) => f.url === p.url)).map((p, i) => `<button data-preset="${i}">+ <span data-noi18n>${esc(p.name)}</span></button>`).join('')}</div>
        </div>
      </div>
      <div class="psec"><h3>YouTube &amp; Lumen Player</h3><div class="pcard">${sw('autoLumen', 'YouTube-Links automatisch im Lumen Player öffnen', 'Gilt für Links aus Suche, Lesezeichen und anderen Seiten. Auf youtube.com selbst surfst du normal weiter.')}</div></div>
      <div class="psec"><h3>Datenschutz</h3><div class="row"><button class="btn sm" data-clear="history">${icon('clock')}Verlauf löschen</button><button class="btn sm" data-clear="cache">${icon('trash')}Cache leeren</button><button class="btn sm danger" data-clear="cookies">${icon('trash')}Cookies &amp; Websitedaten</button></div></div>
      <div class="psec"><h3>Über</h3><p class="note" data-noi18n>Lumen Browser ${esc(info.version || '')} · Android ${esc(info.android || '')} · Chromium ${esc(String(info.chrome || '').split('.')[0])}</p></div>`;
    renderDefault();
    const fill = (el) => el.style.setProperty('--p', (el.value - el.min) / (el.max - el.min) * 100 + '%');
    $$('input[type=range]', body).forEach(fill);
    body.onchange = (e) => {
      const el = e.target;
      if (el.dataset.set) { settings[el.dataset.set] = el.checked; saveSettings(); applySettings(); }
      if (el.dataset.feed) { settings.feeds[+el.dataset.feed].enabled = el.checked; saveSettings(); news.loadedAt = 0; }
      if (el.id === 'bgImg') { settings.bgImage = el.value.trim(); saveSettings(); }
      if (el.id === 'perFeed') { news.loadedAt = 0; }
    };
    body.oninput = (e) => { if (e.target.id === 'perFeed') { settings.newsPerFeed = +e.target.value; $('#perOut', body).textContent = e.target.value; fill(e.target); saveSettings(); } };
    body.onclick = async (e) => {
      const t = e.target;
      const lg = t.closest('[data-lang]');
      if (lg) { setLanguage(lg.dataset.lang); return; }
      if (t.closest('#defSet')) { A.requestDefault(); return; }
      const eng = t.closest('[data-eng]');
      if (eng) { setEngine(eng.dataset.eng); renderPanel(); return; }
      const sg = t.closest('[data-seg] button');
      if (sg) {
        const key = sg.parentElement.dataset.seg;
        settings[key] = sg.dataset.v;
        saveSettings();
        applySettings();
        $$('button', sg.parentElement).forEach((b) => b.classList.toggle('on', b === sg));
        if (key === 'background') $('#bgImgFld', body).hidden = sg.dataset.v !== 'image';
        return;
      }
      const acc = t.closest('[data-acc]');
      if (acc) { settings.accent = acc.dataset.acc; saveSettings(); applySettings(); $$('.swatch', body).forEach((x) => x.classList.toggle('on', x === acc)); return; }
      if (t.closest('#ceSave')) {
        const url = $('#ceUrl', body).value.trim();
        if (!/^https?:\/\/.+%s/.test(url)) { toast('Die URL muss mit https:// beginnen und %s enthalten'); return; }
        settings.customEngine = { name: $('#ceName', body).value.trim() || hostOf(url), url };
        settings.engine = 'custom';
        saveSettings();
        renderEngines();
        renderPanel();
        toast('Eigene Suche gespeichert und ausgewählt');
        return;
      }
      const del = t.closest('[data-feeddel]');
      if (del) { settings.feeds.splice(+del.dataset.feeddel, 1); saveSettings(); news.loadedAt = 0; renderPanel(); return; }
      const pre = t.closest('[data-preset]');
      if (pre) {
        const p = NEWS.PRESETS.filter((x) => !settings.feeds.some((f) => f.url === x.url))[+pre.dataset.preset];
        if (p) { settings.feeds.push({ id: uid(), name: p.name, url: p.url, cat: p.cat, enabled: true }); saveSettings(); news.loadedAt = 0; renderPanel(); toast(`${p.name} hinzugefügt`); }
        return;
      }
      if (t.closest('#fAdd')) {
        const url = $('#fUrl', body).value.trim();
        if (!isHttp(url)) { toast('Bitte eine gültige Feed-URL (https://…) eingeben'); return; }
        try {
          const xml = await fetchText(url);
          const items = NEWS.parse(xml, { name: 'Test', cat: 'Test' });
          const m = /<title[^>]*>(?:<!\[CDATA\[)?([^<\]]+)/i.exec(xml);
          settings.feeds.push({ id: uid(), name: $('#fName', body).value.trim() || (m ? m[1].trim() : hostOf(url)), url, cat: $('#fCat', body).value.trim() || 'Allgemein', enabled: true });
          saveSettings();
          news.loadedAt = 0;
          renderPanel();
          toast(`Quelle hinzugefügt – ${items.length} Meldungen gefunden`);
        } catch (err) {
          toast('Das ist kein lesbarer RSS/Atom-Feed: ' + String(err.message || err));
        }
        return;
      }
      if (t.closest('#feedsReset')) { settings.feeds = NEWS.DEFAULT_FEEDS.map((f) => ({ ...f })); saveSettings(); news.loadedAt = 0; renderPanel(); return; }
      const cl = t.closest('[data-clear]');
      if (cl) {
        const what = cl.dataset.clear;
        const labels = { history: 'Verlauf', cache: 'Cache', cookies: 'Cookies & Websitedaten' };
        openModal({ title: `${labels[what]} löschen?`, body: '<p class="note" style="margin:0">Das lässt sich nicht rückgängig machen.</p>',
          actions: [{ label: 'Abbrechen' }, { label: 'Löschen', primary: true, fn: () => { if (what === 'history') { hist = []; store('history', hist); } else A.clearData(what); toast(`${labels[what]} gelöscht`); } }] });
      }
    };
  }

  // ---------- Zurück-Taste ----------
  window.__lumenBack = () => {
    if (!$('#modalWrap').hidden) { closeModal(); return true; }
    if (!$('#sheetWrap').hidden) { hideSheet(); return true; }
    if (findMode) { closeFind(); return true; }
    if (view === 'sug') { addr.blur(); leaveSug(); return true; }
    if (view === 'panel') { closePanel(); return true; }
    if (view === 'tabs') { setView(baseView()); return true; }
    return false;
  };

  // ---------- Sitzung ----------
  const saveSession = debounce(() => {
    store('session', {
      tabs: tabs.map((t) => ({ type: t.type, url: t.type === 'web' && !/^content:/.test(t.url) && !isPdfView(t.url) ? t.url : '', title: t.title })),
      active: tabs.findIndex((t) => t.id === activeId)
    });
  }, 600);
  function restoreSession() {
    const s = load('session', null);
    if (settings.restoreSession && s && Array.isArray(s.tabs) && s.tabs.length) {
      s.tabs.forEach((x) => {
        if (x.type === 'player') createTab({ type: 'player', url: PLAYER_URL + '?lang=' + settings.lang, active: false, lazy: true });
        else if (x.type === 'web' && x.url) createTab({ url: x.url, title: x.title, active: false, lazy: true });
        else if (x.type === 'newtab' || !x.url) createTab({ active: false });
      });
      if (!tabs.length) createTab();
      else activate(tabs[Math.max(0, Math.min(s.active || 0, tabs.length - 1))].id);
    } else {
      createTab();
    }
  }

  // ---------- Start ----------
  applySettings();
  restoreSession();
  A.ready();
})();
