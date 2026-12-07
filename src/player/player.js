/* Lumen Player – YouTube-Webversion
   Abgeleitet vom Desktop-Lumen-Player: gleiche Bedienung, gleiche Tastenkürzel,
   Quelle ist der offizielle YouTube-IFrame-Player statt lokaler Dateien. */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const YTP = window.LumenYTParse;
  const I18N = window.LumenI18n;
  const ls = {
    get(k, d) { try { const x = localStorage.getItem('lumenyt:' + k); return x == null ? d : JSON.parse(x); } catch (e) { return d; } },
    set(k, x) { try { localStorage.setItem('lumenyt:' + k, JSON.stringify(x)); } catch (e) { /* voll */ } },
    del(k) { try { localStorage.removeItem('lumenyt:' + k); } catch (e) { /* egal */ } }
  };
  const fmt = (t) => { if (!isFinite(t) || t < 0) return '–:––'; t = Math.floor(t); const h = t / 3600 | 0, m = (t % 3600) / 60 | 0, s = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fill = (el) => el.style.setProperty('--p', (el.value - el.min) / (el.max - el.min) * 100 + '%');
  const use = (sel, n) => $(sel + ' use').setAttribute('href', '#i-' + n);
  const thumb = (id, q = 'mqdefault') => `https://i.ytimg.com/vi/${id}/${q}.jpg`;
  const watchURL = (id) => 'https://www.youtube.com/watch?v=' + id;

  const stage = $('#stage');
  let P = null, ready = false;
  const pending = [];
  let queue = ls.get('queue', []);
  let cur = ls.get('cur', -1);
  let hist = ls.get('hist', []);
  let repeat = ls.get('repeat', 'off');
  let shuffle = ls.get('shuffle', false);
  let vol = ls.get('vol', 100);
  let muted = false;
  let rate = 1;
  let showRemain = false;
  let state = -1;
  let ccOn = false;
  let opts = ls.get('opts', { amb: true, autoNext: true, resume: true });
  I18N.setLang(new URLSearchParams(location.search).get('lang') || ls.get('lang', 'de'));
  if (cur >= queue.length) cur = queue.length ? 0 : -1;

  // ---------- OSD ----------
  let osdT;
  const osd = (m) => { const o = $('#osd'); o.textContent = m; o.classList.add('on'); clearTimeout(osdT); osdT = setTimeout(() => o.classList.remove('on'), 1400); };

  // ---------- Linse ----------
  (function ring() {
    let s = '';
    for (let i = 0; i < 24; i++) s += `<line x1="120" y1="10" x2="120" y2="22" opacity=".9" transform="rotate(${i * 15} 120 120)"/><line x1="120" y1="10" x2="120" y2="16" opacity=".5" transform="rotate(${i * 15 + 7.5} 120 120)"/>`;
    $('#ring').innerHTML = s;
  })();

  // ---------- YouTube-API laden ----------
  window.onYouTubeIframeAPIReady = () => {
    P = new YT.Player('yt', {
      width: '100%', height: '100%',
      host: 'https://www.youtube.com',
      playerVars: { controls: 0, disablekb: 1, rel: 0, playsinline: 1, iv_load_policy: 3, fs: 0, modestbranding: 1, cc_load_policy: 0, enablejsapi: 1, origin: location.origin },
      events: { onReady, onStateChange, onError, onPlaybackRateChange: (e) => { rate = e.data; $('#rate').value = String(rate); } }
    });
  };
  (function loadApi() {
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { stage.classList.add('has'); showErr('YouTube nicht erreichbar', 'Der YouTube-Player konnte nicht geladen werden. Bist du online?', false); };
    document.head.appendChild(s);
  })();

  function onReady() {
    ready = true;
    P.setVolume(vol);
    buildRates([0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
    const p = new URLSearchParams(location.search);
    if (p.get('v') || p.get('list')) {
      const o = { id: p.get('v') || undefined, list: p.get('list') || undefined, t: +p.get('t') || undefined };
      history.replaceState(null, '', '/');
      handle(o, p.get('add') === '1');
    } else if (cur >= 0 && queue[cur]) {
      // Letztes Video bereitlegen, aber nicht automatisch starten
      const it = queue[cur];
      P.cueVideoById({ videoId: it.id, startSeconds: opts.resume ? (ls.get('pos:' + it.id, 0) || 0) : 0 });
      showCurrent();
    }
    while (pending.length) { const [o, a] = pending.shift(); handle(o, a); }
    renderQueue();
  }

  // ---------- Öffentliche Schnittstelle für den Lumen Browser ----------
  window.LumenYT = {
    play: (o) => handle(o, false),
    add: (o) => handle(o, true)
  };
  function handle(o, addOnly) {
    if (!o || (!o.id && !o.list)) return;
    if (!ready) { pending.push([o, addOnly]); return; }
    if (o.list) importPlaylist(o.list, o.id, addOnly);
    else if (addOnly) { enqueue(o.id); osd('Zur Warteschlange hinzugefügt'); }
    else playNow(o.id, o.t);
  }

  // ---------- Warteschlange ----------
  const saveQ = () => { ls.set('queue', queue); ls.set('cur', cur); };
  function mkItem(id) { return { id, title: '', author: '', dur: 0 }; }
  function enqueue(id) {
    let i = queue.findIndex((x) => x.id === id);
    if (i < 0) { queue.push(mkItem(id)); i = queue.length - 1; fetchMeta(queue[i]); }
    saveQ(); renderQueue();
    if (cur < 0 && !stage.classList.contains('has')) { cur = i; saveQ(); P.cueVideoById(id); showCurrent(); }
    return i;
  }
  function playNow(id, t) {
    let i = queue.findIndex((x) => x.id === id);
    if (i < 0) {
      i = cur >= 0 ? cur + 1 : queue.length;
      queue.splice(i, 0, mkItem(id));
      fetchMeta(queue[i]);
    }
    playIndex(i, t);
  }
  function playIndex(i, t) {
    if (!ready || i < 0 || i >= queue.length) return;
    saveResume();
    cur = i;
    const it = queue[i];
    it.err = false;
    let start = t || 0;
    if (!t && opts.resume) start = ls.get('pos:' + it.id, 0) || 0;
    ab = [null, null]; renderAB();
    $('#err').hidden = true;
    P.loadVideoById({ videoId: it.id, startSeconds: start });
    if (start > 5 && !t) osd('Fortgesetzt bei ' + fmt(start));
    P.setPlaybackRate(rate);
    showCurrent();
    addHist(it);
    saveQ();
    renderQueue();
  }
  function showCurrent() {
    const it = queue[cur];
    if (!it) return;
    stage.classList.add('has');
    setTitle(it);
    const a = $('#amb');
    a.onerror = () => { a.classList.remove('on'); };
    a.src = thumb(it.id, 'hqdefault');
    a.classList.toggle('on', !!opts.amb);
    $('#tipImg').src = thumb(it.id);
  }
  function setTitle(it) {
    $('#title').innerHTML = esc(it.title || 'YouTube-Video') + (it.author ? `<small>${esc(it.author)}</small>` : '') + (it.live ? '<span class="live">LIVE</span>' : '');
    document.title = (it.title ? it.title + ' · ' : '') + 'Lumen Player';
  }
  function next(auto) {
    if (!queue.length) return;
    let n;
    if (shuffle && queue.length > 1) { do n = Math.random() * queue.length | 0; while (n === cur); }
    else n = cur + 1;
    if (n >= queue.length) {
      if (repeat === 'all' || !auto) n = 0;
      else { osd('Ende der Warteschlange'); return; }
    }
    playIndex(n);
  }
  function prev() {
    if (ready && P.getCurrentTime() > 3) { P.seekTo(0, true); return; }
    if (queue.length) playIndex(cur > 0 ? cur - 1 : queue.length - 1);
  }
  function toggle() {
    if (!ready) return;
    if (!queue.length) { $('#addIn').focus(); return; }
    if (cur < 0) { playIndex(0); return; }
    if (state === 1 || state === 3) P.pauseVideo(); else P.playVideo();
  }
  const skip = (d) => { if (!ready) return; const dur = P.getDuration(); P.seekTo(Math.max(0, Math.min(dur || 1e9, P.getCurrentTime() + d)), true); osd((d > 0 ? '+' : '−') + Math.abs(d) + ' s'); };

  // Titel und Kanal über oEmbed nachladen
  const metaQ = [];
  let metaBusy = 0;
  function fetchMeta(it) {
    if (!it || (it.title && it.author)) return;
    metaQ.push(it);
    pumpMeta();
  }
  function pumpMeta() {
    while (metaBusy < 4 && metaQ.length) {
      const it = metaQ.shift();
      metaBusy++;
      fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(watchURL(it.id)))
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { if (j) { it.title = it.title || j.title; it.author = it.author || j.author_name; saveQ(); renderQueue(); if (queue[cur] === it) setTitle(it); } })
        .catch(() => {})
        .finally(() => { metaBusy--; pumpMeta(); });
    }
  }

  // Playlists über einen unsichtbaren Hilfsplayer auflösen
  function importPlaylist(list, startId, addOnly) {
    osd('Playlist wird geladen …');
    const host = $('#ytHelper');
    host.innerHTML = '<div id="ytHelperInner"></div>';
    let done = false;
    let helper;
    const finish = (ids) => {
      if (done) return;
      done = true;
      try { helper.destroy(); } catch (e) { /* egal */ }
      host.innerHTML = '';
      if (!ids || !ids.length) {
        osd('Playlist konnte nicht geladen werden');
        if (startId) handle({ id: startId }, addOnly);
        return;
      }
      let added = 0;
      ids.forEach((id) => { if (!queue.some((x) => x.id === id)) { queue.push(mkItem(id)); added++; } });
      queue.forEach((x) => { if (!x.title) fetchMeta(x); });
      saveQ();
      renderQueue();
      osd(`${ids.length} Videos aus der Playlist${added < ids.length ? ` (${added} neu)` : ''}`);
      if (!addOnly) playIndex(queue.findIndex((x) => x.id === (startId && ids.includes(startId) ? startId : ids[0])));
    };
    helper = new YT.Player('ytHelperInner', {
      width: 200, height: 200,
      playerVars: { listType: 'playlist', list, autoplay: 0, controls: 0, origin: location.origin },
      events: {
        onReady: (e) => {
          let tries = 0;
          const poll = () => {
            const ids = e.target.getPlaylist && e.target.getPlaylist();
            if (ids && ids.length) finish(ids);
            else if (++tries < 40) setTimeout(poll, 250);
            else finish(null);
          };
          poll();
        },
        onError: () => finish(null)
      }
    });
    setTimeout(() => finish(null), 15000);
  }

  // ---------- Verlauf ----------
  function addHist(it) {
    hist = hist.filter((h) => h.id !== it.id);
    hist.unshift({ id: it.id, title: it.title, author: it.author, time: Date.now() });
    if (hist.length > 200) hist.length = 200;
    ls.set('hist', hist);
    renderHist();
  }
  function updHist(it) {
    const h = hist.find((x) => x.id === it.id);
    if (h) { h.title = it.title; h.author = it.author; ls.set('hist', hist); renderHist(); }
  }

  // ---------- Ereignisse vom Player ----------
  function onStateChange(e) {
    state = e.data;
    const playing = state === 1;
    use('#bPlay', playing || state === 3 ? 'pause' : 'play');
    $('#bPlay').setAttribute('aria-label', playing ? 'Pause' : 'Abspielen');
    if (playing) {
      const it = queue[cur];
      const d = P.getVideoData ? P.getVideoData() : null;
      if (it && d) {
        let changed = false;
        if (d.title && it.title !== d.title) { it.title = d.title; changed = true; }
        if (d.author && it.author !== d.author) { it.author = d.author; changed = true; }
        it.live = !!d.isLive;
        const dur = P.getDuration();
        if (dur && !it.live && Math.abs((it.dur || 0) - dur) > 1) { it.dur = dur; changed = true; }
        setTitle(it);
        if (changed) { saveQ(); updHist(it); }
      }
      const rates = P.getAvailablePlaybackRates();
      if (rates && rates.length) buildRates(rates);
      wake();
    }
    if (state === 2) { stage.classList.remove('idle'); saveResume(); }
    if (state === 0) {
      const it = queue[cur];
      if (it) ls.del('pos:' + it.id);
      if (repeat === 'one') { P.seekTo(0, true); P.playVideo(); }
      else if (opts.autoNext) next(true);
    }
    renderQueue();
  }
  function onError(e) {
    const it = queue[cur];
    if (it) it.err = true;
    const c = e.data;
    const msg = c === 2 ? 'Die Video-ID ist ungültig.'
      : c === 5 ? 'Der Player konnte dieses Video nicht wiedergeben.'
      : c === 100 ? 'Dieses Video wurde entfernt oder ist privat.'
      : (c === 101 || c === 150 || c === 152 || c === 153) ? 'Der Uploader erlaubt das Abspielen ausserhalb von YouTube nicht. Du kannst es direkt auf YouTube ansehen.'
      : 'Unbekannter Fehler (' + c + ').';
    showErr('Video lässt sich nicht abspielen', msg, true);
    renderQueue();
    if (opts.autoNext && queue.length > 1 && (c === 100 || c === 101 || c === 150)) {
      setTimeout(() => { if (!$('#err').hidden && queue[cur] === it) next(true); }, 6000);
    }
  }
  function showErr(t, m, withYt) {
    $('#errT').textContent = t;
    $('#errMsg').textContent = m;
    $('#errYt').hidden = !withYt || !queue[cur];
    $('#errNext').hidden = queue.length < 2;
    $('#err').hidden = false;
  }
  $('#errNext').onclick = () => { $('#err').hidden = true; next(false); };
  $('#errYt').onclick = () => { const it = queue[cur]; if (it) window.open(watchURL(it.id), '_blank'); };

  // ---------- Zeitleiste ----------
  const bar = $('#bar');
  let drag = false, lastSave = 0;
  function saveResume() {
    const it = queue[cur];
    if (!ready || !it || it.live) return;
    const t = P.getCurrentTime(), d = P.getDuration();
    if (!d) return;
    if (t > 15 && t < d - 20) ls.set('pos:' + it.id, Math.floor(t)); else ls.del('pos:' + it.id);
  }
  function updTime() {
    if (!ready || !P.getDuration) return;
    const d = P.getDuration() || 0, t = P.getCurrentTime() || 0;
    const p = d ? t / d * 100 : 0;
    $('#prog').style.width = p + '%';
    $('#knob').style.left = p + '%';
    $('#buf').style.width = ((P.getVideoLoadedFraction && P.getVideoLoadedFraction()) || 0) * 100 + '%';
    const it = queue[cur];
    $('#time').textContent = it && it.live ? 'LIVE · ' + fmt(t) : (showRemain ? '−' + fmt(d - t) : fmt(t)) + ' / ' + fmt(d);
    if (ab[0] != null && ab[1] != null && t >= ab[1]) P.seekTo(ab[0], true);
    if (Date.now() - lastSave > 4000 && state === 1) { lastSave = Date.now(); saveResume(); }
  }
  setInterval(updTime, 200);
  const pct = (e) => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  bar.addEventListener('pointerdown', (e) => { if (!ready || !P.getDuration()) return; drag = true; bar.classList.add('drag'); bar.setPointerCapture(e.pointerId); P.seekTo(pct(e) * P.getDuration(), true); });
  bar.addEventListener('pointermove', (e) => { hover(e); if (drag) P.seekTo(pct(e) * P.getDuration(), false); });
  bar.addEventListener('pointerup', (e) => { if (drag) P.seekTo(pct(e) * P.getDuration(), true); drag = false; bar.classList.remove('drag'); });
  bar.addEventListener('pointerleave', () => { if (!drag) $('#tip').classList.remove('on'); });
  function hover(e) {
    if (!ready || !P.getDuration()) return;
    const p = pct(e), w = bar.clientWidth, tip = $('#tip');
    tip.classList.add('on');
    $('#tipT').textContent = fmt(p * P.getDuration());
    tip.style.left = Math.max(88, Math.min(w - 88, p * w)) + 'px';
  }
  $('#time').onclick = () => { showRemain = !showRemain; updTime(); };

  // ---------- A-B-Schleife ----------
  let ab = [null, null];
  function abToggle() {
    if (!ready || !P.getDuration()) return;
    const t = P.getCurrentTime();
    if (ab[0] == null) { ab[0] = t; osd('Punkt A bei ' + fmt(t)); }
    else if (ab[1] == null) { if (t <= ab[0] + 0.5) { osd('B muss nach A liegen'); return; } ab[1] = t; P.seekTo(ab[0], true); osd('A-B-Schleife aktiv'); }
    else { ab = [null, null]; osd('Schleife aus'); }
    renderAB();
  }
  function renderAB() {
    const r = $('#abr'), d = ready && P.getDuration ? P.getDuration() : 0;
    $('#bAB').classList.toggle('on', ab[0] != null);
    if (ab[0] != null && d) { const a = ab[0] / d * 100, b = (ab[1] ?? ab[0] + d * 0.004) / d * 100; r.style.display = 'block'; r.style.left = a + '%'; r.style.width = Math.max(0.4, b - a) + '%'; }
    else r.style.display = 'none';
  }

  // ---------- Lautstärke, Tempo, Untertitel ----------
  function setVol(x, show) {
    vol = Math.round(Math.max(0, Math.min(100, x)));
    if (vol > 0) muted = false;
    if (ready) { P.setVolume(vol); if (muted || vol === 0) P.mute(); else P.unMute(); }
    ls.set('vol', vol);
    const s = $('#vol'); s.value = vol; fill(s);
    $('#volP').textContent = vol + '%';
    use('#bMute', muted || vol === 0 ? 'mute' : vol < 50 ? 'vol1' : 'vol');
    if (show) osd(muted ? 'Stumm' : 'Lautstärke ' + vol + '%');
  }
  $('#vol').addEventListener('input', (e) => setVol(+e.target.value));
  $('#bMute').onclick = () => { muted = !muted; if (!muted && vol === 0) vol = 50; setVol(vol, true); };
  function buildRates(rates) {
    const sel = $('#rate');
    const key = rates.join(',');
    if (sel.dataset.k === key) return;
    sel.dataset.k = key;
    sel.innerHTML = rates.map((r) => `<option value="${r}">${String(r).replace('.', ',')}×</option>`).join('');
    sel.value = String(rate);
  }
  function setRate(r) {
    if (!ready) return;
    const rates = P.getAvailablePlaybackRates() || [1];
    r = rates.reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a), 1);
    rate = r;
    P.setPlaybackRate(r);
    $('#rate').value = String(r);
    osd('Geschwindigkeit ' + String(r).replace('.', ',') + '×');
  }
  $('#rate').onchange = (e) => setRate(+e.target.value);
  function cc() {
    if (!ready) return;
    ccOn = !ccOn;
    try {
      if (ccOn) { P.loadModule('captions'); P.setOption('captions', 'track', { languageCode: 'de' }); }
      else P.unloadModule('captions');
    } catch (e) { /* nicht für jedes Video verfügbar */ }
    $('#bCC').classList.toggle('on', ccOn);
    osd(ccOn ? 'Untertitel an (wenn vorhanden)' : 'Untertitel aus');
  }
  $('#bCC').onclick = cc;

  // ---------- Bild ----------
  let pic = ls.get('pic', { b: 100, c: 100, s: 100, h: 0 }), rot = 0, flip = false, zoom = 100;
  const pIds = { pB: 'b', pC: 'c', pS: 's', pH: 'h' };
  function showPic() {
    Object.entries(pIds).forEach(([id, k]) => { const el = $('#' + id); el.value = pic[k]; fill(el); el.nextElementSibling.textContent = k === 'h' ? pic[k] + '°' : pic[k] + '%'; });
    const z = $('#zoom'); z.value = zoom; fill(z); z.nextElementSibling.textContent = zoom + '%';
  }
  function applyPic() {
    const fr = $('#frame');
    fr.style.filter = `brightness(${pic.b}%) contrast(${pic.c}%) saturate(${pic.s}%) hue-rotate(${pic.h}deg)`;
    const W = stage.clientWidth, H = stage.clientHeight;
    let k = 1;
    if (rot % 180 && W && H) k = Math.min(W / H, H / W);
    const s = k * zoom / 100;
    fr.style.transform = `rotate(${rot}deg) scale(${flip ? -s : s},${s})`;
  }
  Object.keys(pIds).forEach((id) => $('#' + id).addEventListener('input', (e) => { pic[pIds[id]] = +e.target.value; ls.set('pic', pic); showPic(); applyPic(); }));
  $('#zoom').oninput = (e) => { zoom = +e.target.value; $('#fill').classList.remove('on'); showPic(); applyPic(); };
  $('#fill').onclick = () => { zoom = zoom === 133 ? 100 : 133; $('#fill').classList.toggle('on', zoom === 133); showPic(); applyPic(); };
  $('#rot').onclick = () => { rot = (rot + 90) % 360; $('#rot').classList.toggle('on', rot !== 0); $('#rot').textContent = rot ? 'Gedreht ' + rot + '°' : 'Drehen 90°'; applyPic(); };
  $('#flip').onclick = () => { flip = !flip; $('#flip').classList.toggle('on', flip); applyPic(); };
  $('#picReset').onclick = () => { pic = { b: 100, c: 100, s: 100, h: 0 }; zoom = 100; rot = 0; flip = false; ls.set('pic', pic); ['#flip', '#rot', '#fill'].forEach((s) => $(s).classList.remove('on')); $('#rot').textContent = 'Drehen 90°'; showPic(); applyPic(); };
  $('#ambOn').checked = opts.amb;
  $('#autoNext').checked = opts.autoNext;
  $('#resumeOn').checked = opts.resume;
  $('#ambOn').onchange = (e) => { opts.amb = e.target.checked; ls.set('opts', opts); $('#amb').classList.toggle('on', opts.amb && stage.classList.contains('has')); };
  $('#autoNext').onchange = (e) => { opts.autoNext = e.target.checked; ls.set('opts', opts); };
  $('#resumeOn').onchange = (e) => { opts.resume = e.target.checked; ls.set('opts', opts); };
  showPic();

  // ---------- Vollbild, Kinomodus, Direktbedienung ----------
  function fs() {
    if (document.fullscreenElement) document.exitFullscreen();
    else stage.requestFullscreen().catch(() => osd('Vollbild hier nicht erlaubt'));
  }
  document.addEventListener('fullscreenchange', () => {
    const f = document.fullscreenElement === stage;
    use('#bFs', f ? 'fsx' : 'fs');
    setTimeout(applyPic, 80);
  });
  function theater() {
    const on = $('#app').classList.toggle('theater');
    $('#bTheater').classList.toggle('on', on);
    ls.set('theater', on);
    setTimeout(applyPic, 60);
  }
  if (ls.get('theater', false)) { $('#app').classList.add('theater'); $('#bTheater').classList.add('on'); }
  function direct() {
    const on = stage.classList.toggle('direct');
    $('#bDirect').classList.toggle('on', on);
    osd(on ? 'Direkt bedienen – Klicks gehen an YouTube' : 'Lumen-Steuerung aktiv');
  }
  $('#bFs').onclick = fs;
  $('#bTheater').onclick = theater;
  $('#bDirect').onclick = direct;

  // ---------- Leerlauf ----------
  let idleT;
  function wake() {
    stage.classList.remove('idle');
    clearTimeout(idleT);
    idleT = setTimeout(() => { if (state === 1 && !drag && !stage.matches(':has(.ctl:hover)') && !stage.classList.contains('direct')) stage.classList.add('idle'); }, 2600);
  }
  stage.addEventListener('pointermove', wake);
  stage.addEventListener('pointerdown', wake);

  // ---------- Listen ----------
  const plEl = $('#pl');
  function rowHTML(it, i, isCur, kind) {
    const playing = isCur && state === 1;
    const sub = [it.author, kind === 'h' && it.time ? new Date(it.time).toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'short' }) : ''].filter(Boolean).join(' · ');
    return `<li draggable="${kind === 'q'}" data-i="${i}" class="${isCur ? 'cur' : ''}${it.err ? ' bad' : ''}">
      <div class="th"><img src="${thumb(it.id)}" alt="" loading="lazy">${it.dur && kind === 'q' ? `<span class="d">${fmt(it.dur)}</span>` : ''}${playing ? '<span class="now"><span class="eqm"><i></i><i></i><i></i></span></span>' : ''}</div>
      <div class="t" data-noi18n><b title="${esc(it.title || it.id)}">${esc(it.title || 'Video ' + it.id)}</b><small>${esc(sub || 'YouTube')}</small></div>
      <button class="x" data-x="${i}" aria-label="Entfernen"><svg class="i"><use href="#i-x"/></svg></button></li>`;
  }
  function renderQueue() {
    const q = $('#q').value.trim().toLowerCase();
    plEl.innerHTML = queue.map((it, i) => (q && !(it.title || '').toLowerCase().includes(q) && !(it.author || '').toLowerCase().includes(q) ? '' : rowHTML(it, i, i === cur, 'q'))).join('');
    $('#qEmpty').hidden = queue.length > 0;
    const tot = queue.reduce((a, b) => a + (b.dur || 0), 0);
    $('#qSum').textContent = queue.length ? `${queue.length} Video${queue.length > 1 ? 's' : ''}${tot ? ' · ' + fmt(tot) : ''}` : 'Leer';
    $('#bPrev').disabled = $('#bNext').disabled = queue.length < 2;
    renderInfo();
  }
  function renderHist() {
    $('#hl').innerHTML = hist.map((it, i) => rowHTML(it, i, false, 'h')).join('');
    $('#hEmpty').hidden = hist.length > 0;
    $('#hSum').textContent = hist.length ? hist.length + ' Videos' : '';
  }
  plEl.addEventListener('click', (e) => {
    const x = e.target.closest('.x');
    if (x) {
      const i = +x.dataset.x;
      const wasCur = i === cur;
      queue.splice(i, 1);
      if (i < cur) cur--;
      else if (wasCur) {
        cur = -1;
        if (queue.length) playIndex(Math.min(i, queue.length - 1));
        else { P.stopVideo(); stage.classList.remove('has'); $('#amb').classList.remove('on'); document.title = 'Lumen Player'; }
      }
      saveQ(); renderQueue();
      return;
    }
    const li = e.target.closest('li');
    if (li) playIndex(+li.dataset.i);
  });
  $('#hl').addEventListener('click', (e) => {
    const x = e.target.closest('.x');
    if (x) { hist.splice(+x.dataset.x, 1); ls.set('hist', hist); renderHist(); return; }
    const li = e.target.closest('li');
    if (li) { const h = hist[+li.dataset.i]; if (h) playNow(h.id); }
  });
  let dragI = null;
  plEl.addEventListener('dragstart', (e) => { const li = e.target.closest('li'); if (!li) return; dragI = +li.dataset.i; li.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'lumen'); });
  plEl.addEventListener('dragover', (e) => { if (dragI == null) return; e.preventDefault(); const li = e.target.closest('li'); $$('#pl li').forEach((x) => x.classList.toggle('over', x === li)); });
  plEl.addEventListener('drop', (e) => {
    if (dragI == null) return;
    e.preventDefault();
    const li = e.target.closest('li');
    if (li) { const to = +li.dataset.i, ci = queue[cur], [m] = queue.splice(dragI, 1); queue.splice(to, 0, m); cur = ci ? queue.indexOf(ci) : -1; saveQ(); }
    dragI = null;
    renderQueue();
  });
  plEl.addEventListener('dragend', () => { dragI = null; renderQueue(); });
  $('#q').addEventListener('input', renderQueue);
  $('#bClr').onclick = () => {
    if (!queue.length) return;
    saveResume();
    queue = []; cur = -1; saveQ();
    if (ready) P.stopVideo();
    stage.classList.remove('has');
    $('#amb').classList.remove('on');
    document.title = 'Lumen Player';
    renderQueue();
    osd('Warteschlange geleert');
  };
  $('#hClr').onclick = () => { hist = []; ls.set('hist', hist); renderHist(); };
  function showModes() {
    $('#bShuf').classList.toggle('on', shuffle);
    $('#bShuf').setAttribute('aria-pressed', shuffle);
    $('#bRep').classList.toggle('on', repeat !== 'off');
    $('#rep1').textContent = repeat === 'one' ? '1' : '';
    $('#bRep').setAttribute('aria-label', { off: 'Wiederholen: aus', all: 'Wiederholen: alle', one: 'Wiederholen: ein Video' }[repeat]);
  }
  $('#bShuf').onclick = () => { shuffle = !shuffle; ls.set('shuffle', shuffle); showModes(); osd(shuffle ? 'Zufallswiedergabe an' : 'Zufallswiedergabe aus'); };
  $('#bRep').onclick = () => { repeat = { off: 'all', all: 'one', one: 'off' }[repeat]; ls.set('repeat', repeat); showModes(); osd({ off: 'Wiederholen aus', all: 'Alle wiederholen', one: 'Video wiederholen' }[repeat]); };
  showModes();

  // ---------- Info ----------
  function renderInfo() {
    const it = queue[cur], dl = $('#info');
    if (!it) { dl.innerHTML = '<dt>Status</dt><dd>Noch nichts geladen</dd>'; return; }
    const d = ready && P.getDuration ? P.getDuration() : 0;
    const rows = [['Titel', esc(it.title || '–')], ['Kanal', esc(it.author || '–')], ['Video-ID', esc(it.id)], ['Dauer', it.live ? 'Livestream' : fmt(d || it.dur)], ['Tempo', String(rate).replace('.', ',') + '×'],
      ['Geladen', ready && P.getVideoLoadedFraction ? Math.round(P.getVideoLoadedFraction() * 100) + ' %' : '–'], ['Position', ready && P.getCurrentTime ? fmt(P.getCurrentTime()) : '–']];
    dl.innerHTML = rows.map(([k, x]) => `<dt>${k}</dt><dd>${x}</dd>`).join('');
  }
  setInterval(() => { if (!$('#pInfo').hidden) renderInfo(); }, 1000);
  $('#openYt').onclick = () => { const it = queue[cur]; if (it) { if (ready) P.pauseVideo(); window.open(watchURL(it.id) + (ready ? '&t=' + Math.floor(P.getCurrentTime()) + 's' : ''), '_blank'); } };
  $('#copyLink').onclick = () => { const it = queue[cur]; if (it) navigator.clipboard.writeText(watchURL(it.id)).then(() => osd('Link kopiert'), () => osd('Kopieren nicht möglich')); };

  // ---------- Reiter ----------
  $('.tabs').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    $$('.tabs button').forEach((x) => x.setAttribute('aria-selected', x === b));
    $$('.pane').forEach((p) => { p.hidden = p.id !== b.dataset.t; });
    if (b.dataset.t === 'pInfo') renderInfo();
  };

  // ---------- Eingabe ----------
  function submit(addOnly) {
    const v = $('#addIn').value.trim();
    if (!v) { $('#addIn').focus(); return; }
    const r = YTP.parse(v, true);
    if (!r) { osd('Das ist kein YouTube-Link'); return; }
    $('#addIn').value = '';
    $('#addIn').blur();
    handle(r, addOnly);
  }
  $('#addForm').onsubmit = (e) => { e.preventDefault(); submit(false); };
  $('#addQ').onclick = () => submit(true);
  $('#addIn').addEventListener('paste', () => setTimeout(() => { const r = YTP.parse($('#addIn').value, true); if (r) $('#addPlay').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], 300); }, 0));

  // ---------- Bedienung ----------
  $('#bPlay').onclick = toggle;
  $('#bPrev').onclick = prev;
  $('#bNext').onclick = () => next(false);
  $('#bBack').onclick = () => skip(-10);
  $('#bFwd').onclick = () => skip(10);
  $('#bAB').onclick = abToggle;
  let clickT;
  $('#hit').addEventListener('click', () => { clearTimeout(clickT); clickT = setTimeout(toggle, 220); });
  $('#hit').addEventListener('dblclick', () => { clearTimeout(clickT); fs(); });
  $('#hHelp').onclick = () => $('#help').showModal();
  $('#helpX').onclick = () => $('#help').close();
  document.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && e.detail) b.blur(); });
  $$('input[type=range]').forEach((r) => r.addEventListener('change', () => r.blur()));

  // Links in den Player ziehen
  window.addEventListener('dragover', (e) => { if (dragI == null) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (dragI != null) return;
    e.preventDefault();
    const u = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    const r = u && YTP.parse(u.split('\n')[0], true);
    if (r) handle(r, false); else osd('Das ist kein YouTube-Link');
  });

  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input:not([type=range]):not([type=checkbox]),select,textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    if ($('#help').open && e.key !== '?') return;
    if (e.target.matches('input[type=range]') && e.key.startsWith('Arrow')) return;
    const k = e.key, K = k.length === 1 ? k.toLowerCase() : k;
    let h = true;
    switch (K) {
      case ' ': case 'k': toggle(); break;
      case 'ArrowLeft': skip(e.shiftKey ? -1 : -5); break;
      case 'ArrowRight': skip(e.shiftKey ? 1 : 5); break;
      case 'j': skip(-10); break;
      case 'l': skip(10); break;
      case 'ArrowUp': setVol(vol + 5, true); break;
      case 'ArrowDown': setVol(vol - 5, true); break;
      case 'm': $('#bMute').click(); break;
      case 'f': fs(); break;
      case 't': theater(); break;
      case 'd': direct(); break;
      case 'n': next(false); break;
      case 'p': prev(); break;
      case '[': setRate(rate - 0.25); break;
      case ']': setRate(rate + 0.25); break;
      case '=': setRate(1); break;
      case 'b': abToggle(); break;
      case 'c': cc(); break;
      case 'o': $('#addIn').focus(); break;
      case '?': if ($('#help').open) $('#help').close(); else $('#help').showModal(); break;
      default:
        if (/^[0-9]$/.test(k) && ready && P.getDuration()) P.seekTo(P.getDuration() * +k / 10, true);
        else h = false;
    }
    if (h) { e.preventDefault(); wake(); }
  });

  const ro = new ResizeObserver(applyPic);
  ro.observe(stage);
  window.addEventListener('beforeunload', saveResume);
  setVol(vol);
  renderQueue();
  renderHist();
  applyPic();
  if (cur >= 0 && queue[cur]) showCurrent();
  queue.forEach((x) => { if (!x.title) fetchMeta(x); });
})();
