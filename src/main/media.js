'use strict';
// Lumen Video-Downloader
// Erkennt Videos und Streams auf Webseiten (über webrequest.js) und lädt sie herunter:
// - Videodateien (MP4, WebM, MOV …) direkt
// - HLS-Streams (.m3u8): alle Qualitäten, AES-128-verschlüsselte Streams, fMP4- und TS-Segmente;
//   TS wird mit mux.js zu MP4 umgepackt (ohne Neukodierung), sonst bleibt es .ts
// Nicht möglich: DRM (Netflix, Disney+ …), DASH mit getrennten Spuren, YouTube.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, webContents: WC } = require('electron');
const hub = require('./webrequest');

let muxjs = null;
try { muxjs = require('mux.js'); } catch (_) { /* dann bleiben TS-Streams .ts */ }

let ses = null;
let send = () => {};
let nextId = () => Date.now();
const tabs = new Map(); // webContents-ID → { items: Map(key → item), suppress: Set(url) }
const jobs = new Map(); // Download-ID → { abort }
let itemSeq = 0;

const MIN_FILE = 300 * 1024; // kleinere Dateien sind meist Vorschauen, Werbe-Clips oder Teilstücke
const SKIP_HOST = /(^|\.)(googlevideo\.com|doubleclick\.net|googlesyndication\.com|imasdk\.googleapis\.com)$/;

function tabOf(id) {
  if (!tabs.has(id)) tabs.set(id, { items: new Map(), suppress: new Set() });
  return tabs.get(id);
}
function changed(wcId) {
  const t = tabs.get(wcId);
  send('media:changed', { wcId, count: t ? [...t.items.values()].filter((x) => !x.hidden).length : 0 });
}
function clearTab(wcId) {
  if (!tabs.has(wcId)) return;
  tabs.delete(wcId);
  changed(wcId);
}
function lowerHeaders(h) {
  const o = {};
  for (const [k, v] of Object.entries(h || {})) o[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
  return o;
}
function pageInfo(wcId) {
  const wc = WC.fromId(wcId);
  if (!wc || wc.isDestroyed()) return { url: '', title: '' };
  return { url: wc.getURL(), title: wc.getTitle() };
}
function reqHeaders(page) {
  const h = {};
  if (page && /^https?:/.test(page)) { h.Referer = page; try { h.Origin = new URL(page).origin; } catch (_) { /* egal */ } }
  return h;
}
async function fetchText(url, page) {
  const r = await ses.fetch(url, { headers: reqHeaders(page) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}
async function fetchBuf(url, page, signal, range) {
  const h = reqHeaders(page);
  if (range) h.Range = range;
  const r = await ses.fetch(url, { headers: h, signal });
  if (!r.ok) throw new Error(`HTTP ${r.status} bei ${url.slice(0, 80)}`);
  return Buffer.from(await r.arrayBuffer());
}

// ---------- HLS ----------
function attrs(line) {
  const o = {};
  const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
  let m;
  while ((m = re.exec(line))) o[m[1]] = m[2].replace(/^"|"$/g, '');
  return o;
}
function parseM3u8(text, base) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines[0] !== '#EXTM3U') throw new Error('Keine HLS-Playlist');
  const abs = (u) => new URL(u, base).href;
  if (lines.some((l) => l.startsWith('#EXT-X-STREAM-INF'))) {
    const variants = [];
    const audio = {};
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.startsWith('#EXT-X-MEDIA:')) {
        const a = attrs(l);
        if (a.TYPE === 'AUDIO' && a.URI && (!audio[a['GROUP-ID']] || a.DEFAULT === 'YES')) audio[a['GROUP-ID']] = abs(a.URI);
      }
      if (l.startsWith('#EXT-X-STREAM-INF:')) {
        const a = attrs(l);
        let j = i + 1;
        while (j < lines.length && lines[j].startsWith('#')) j++;
        if (j < lines.length) {
          const res = a.RESOLUTION ? a.RESOLUTION.split('x').map(Number) : null;
          variants.push({ url: abs(lines[j]), bandwidth: Number(a['AVERAGE-BANDWIDTH'] || a.BANDWIDTH || 0), width: res ? res[0] : 0, height: res ? res[1] : 0, codecs: a.CODECS || '', audio: a.AUDIO || null });
        }
      }
    }
    for (const v of variants) v.audioUrl = v.audio && audio[v.audio] ? audio[v.audio] : null;
    variants.sort((a, b) => (b.height - a.height) || (b.bandwidth - a.bandwidth));
    return { master: true, variants };
  }
  const segs = [];
  let dur = 0;
  let key = null;
  let map = null;
  let seq = 0;
  let pendingDur = 0;
  let byterange = null;
  let lastEnd = 0;
  let live = true;
  let drm = false;
  for (const l of lines) {
    if (l.startsWith('#EXT-X-MEDIA-SEQUENCE:')) seq = Number(l.split(':')[1]) || 0;
    else if (l.startsWith('#EXT-X-ENDLIST')) live = false;
    else if (l.startsWith('#EXT-X-PLAYLIST-TYPE:VOD')) live = false;
    else if (l.startsWith('#EXT-X-KEY:')) {
      const a = attrs(l);
      if (!a.METHOD || a.METHOD === 'NONE') key = null;
      else if (a.METHOD === 'AES-128' && (!a.KEYFORMAT || a.KEYFORMAT === 'identity')) key = { uri: abs(a.URI), iv: a.IV || null };
      else { drm = true; key = { drm: true }; }
    } else if (l.startsWith('#EXT-X-MAP:')) {
      const a = attrs(l);
      map = { url: abs(a.URI), range: a.BYTERANGE || null };
    } else if (l.startsWith('#EXTINF:')) pendingDur = parseFloat(l.slice(8)) || 0;
    else if (l.startsWith('#EXT-X-BYTERANGE:')) byterange = l.slice(17);
    else if (!l.startsWith('#')) {
      let range = null;
      if (byterange) {
        const [len, off] = byterange.split('@');
        const start = off !== undefined ? Number(off) : lastEnd;
        range = `bytes=${start}-${start + Number(len) - 1}`;
        lastEnd = start + Number(len);
        byterange = null;
      }
      segs.push({ url: abs(l), dur: pendingDur, key, map, seq: seq + segs.length, range });
      dur += pendingDur;
      pendingDur = 0;
    }
  }
  return { master: false, segs, duration: dur, live, drm };
}
function hmsOf(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

async function addHls(wcId, url) {
  const t = tabOf(wcId);
  if (t.suppress.has(url) || t.items.has(url)) return;
  const page = pageInfo(wcId);
  const item = { id: ++itemSeq, key: url, kind: 'hls', url, page: page.url, title: page.title, variants: [], hidden: true };
  t.items.set(url, item);
  try {
    const pl = parseM3u8(await fetchText(url, page.url), url);
    if (pl.master) {
      for (const v of pl.variants) {
        t.suppress.add(v.url);
        if (v.audioUrl) t.suppress.add(v.audioUrl);
        const child = t.items.get(v.url);
        if (child) t.items.delete(v.url);
      }
      // Dauer und Schutz aus der besten Qualität lesen
      let info = null;
      try { info = parseM3u8(await fetchText(pl.variants[0].url, page.url), pl.variants[0].url); } catch (_) { /* egal */ }
      item.variants = pl.variants.map((v) => ({ url: v.url, audioUrl: v.audioUrl, height: v.height, bandwidth: v.bandwidth }));
      if (info) { item.duration = info.duration; item.live = info.live; item.drm = info.drm; }
    } else {
      item.variants = [{ url, audioUrl: null, height: 0, bandwidth: 0 }];
      item.duration = pl.duration;
      item.live = pl.live;
      item.drm = pl.drm;
      for (const s of pl.segs) t.suppress.add(s.url);
    }
    item.hidden = false;
  } catch (err) {
    t.items.delete(url);
    if (process.env.LUMEN_SELFTEST) console.log('[media] HLS-Fehler', url, String(err));
    return;
  }
  // Segmente, die schon als "Datei" erkannt wurden, wieder entfernen
  for (const [k, it] of t.items) if (it.kind === 'file' && t.suppress.has(k)) t.items.delete(k);
  changed(wcId);
}

function addFile(wcId, url, mime, size) {
  const t = tabOf(wcId);
  const key = url.split('#')[0];
  if (t.suppress.has(key)) return;
  const prev = t.items.get(key);
  if (prev) { if (size > (prev.size || 0)) prev.size = size; return; }
  const page = pageInfo(wcId);
  t.items.set(key, { id: ++itemSeq, key, kind: 'file', url: key, mime, size, page: page.url, title: page.title, hidden: false });
  changed(wcId);
}

function onEvent(event, d) {
  const wcId = d.webContentsId;
  if (typeof wcId !== 'number') return;
  if (event === 'onBeforeRequest') {
    if (d.resourceType === 'mainFrame') clearTab(wcId);
    return;
  }
  if (event !== 'onHeadersReceived' || d.resourceType === 'mainFrame' || d.resourceType === 'subFrame') return;
  if (!d.statusCode || d.statusCode >= 400) return;
  let u;
  try { u = new URL(d.url); } catch (_) { return; }
  if (!/^https?:$/.test(u.protocol) || SKIP_HOST.test(u.hostname)) return;
  const h = lowerHeaders(d.responseHeaders);
  const ct = (h['content-type'] || '').split(';')[0].trim().toLowerCase();
  const p = u.pathname.toLowerCase();
  if (ct.includes('mpegurl') || p.endsWith('.m3u8')) { addHls(wcId, d.url); return; }
  if (/\.(ts|m4s|aac|vtt|srt)$/.test(p) || ct === 'video/mp2t' || ct.includes('dash+xml') || p.endsWith('.mpd')) return;
  const isMedia = (/^(video|audio)\//.test(ct) && ct !== 'audio/mpegurl') || ((/\.(mp4|m4v|webm|mov|mkv|ogv|mp3|m4a|ogg|opus|flac|wav)$/.test(p)) && (!ct || ct === 'application/octet-stream' || ct === 'binary/octet-stream'));
  if (!isMedia) return;
  let size = 0;
  const cr = /\/(\d+)\s*$/.exec(h['content-range'] || '');
  if (cr) size = Number(cr[1]);
  else if (h['content-length'] && d.statusCode === 200) size = Number(h['content-length']);
  if (size && size < MIN_FILE) return;
  addFile(wcId, d.url, ct, size);
}

// ---------- Liste für die Oberfläche ----------
function list(wcId) {
  const t = tabs.get(wcId);
  if (!t) return { title: pageInfo(wcId).title, items: [] };
  const page = pageInfo(wcId);
  const items = [...t.items.values()].filter((x) => !x.hidden).map((x) => ({
    id: x.id, kind: x.kind, url: x.url, mime: x.mime || '', size: x.size || 0, duration: x.duration ? hmsOf(x.duration) : '',
    live: !!x.live, drm: !!x.drm,
    variants: (x.variants || []).map((v, i) => ({ index: i, height: v.height, bandwidth: v.bandwidth, separateAudio: !!v.audioUrl }))
  }));
  // Streams zuerst, dann grosse Dateien
  items.sort((a, b) => (a.kind === b.kind ? (b.size - a.size) : a.kind === 'hls' ? -1 : 1));
  return { title: page.title || x0(t), items };
}
function x0(t) { const it = [...t.items.values()][0]; return it ? it.title : ''; }

// ---------- Herunterladen ----------
function safeName(s) {
  return String(s || 'Video').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Video';
}
function uniquePath(dir, base, ext) {
  let p = path.join(dir, base + ext);
  for (let n = 2; fs.existsSync(p) && n < 1000; n++) p = path.join(dir, `${base} (${n})${ext}`);
  return p;
}
function extFromMime(mime, url) {
  const m = /\.(mp4|m4v|webm|mov|mkv|ogv|mp3|m4a|ogg|opus|flac|wav)(?:$|\?)/i.exec(new URL(url).pathname);
  if (m) return '.' + m[1].toLowerCase();
  return { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov', 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a', 'audio/webm': '.webm', 'audio/ogg': '.ogg', 'video/ogg': '.ogv' }[mime] || '.mp4';
}

function report(job, extra) {
  send('download', { id: job.id, name: path.basename(job.out), url: job.url, path: job.out, total: job.total, received: job.received, kind: 'media', ...extra });
}

async function downloadFile(job, item) {
  const r = await ses.fetch(item.url, { headers: reqHeaders(item.page), signal: job.ctrl.signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  job.total = Number(r.headers.get('content-length')) || item.size || 0;
  const ws = fs.createWriteStream(job.part);
  const reader = r.body.getReader();
  let last = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!ws.write(Buffer.from(value))) await new Promise((res) => ws.once('drain', res));
      job.received += value.byteLength;
      if (Date.now() - last > 400) { last = Date.now(); report(job, { state: 'progressing' }); }
    }
  } finally {
    await new Promise((res) => ws.end(res));
  }
}

// Ein Stream (Video- oder Tonspur) in eine Datei schreiben; TS wird nach Möglichkeit zu MP4 umgepackt
async function downloadPlaylist(job, playlistUrl, page, outPart, onFormat) {
  const pl = parseM3u8(await fetchText(playlistUrl, page), playlistUrl);
  if (pl.master) throw new Error('Unerwartete Master-Playlist');
  if (pl.drm) throw new Error('Dieser Stream ist mit DRM geschützt');
  if (pl.live) throw new Error('Livestreams werden nicht unterstützt');
  const segs = pl.segs;
  const keys = new Map();
  const getKey = async (uri) => { if (!keys.has(uri)) keys.set(uri, fetchBuf(uri, page, job.ctrl.signal)); return keys.get(uri); };
  const ws = fs.createWriteStream(outPart);
  const write = (b) => (ws.write(b) ? Promise.resolve() : new Promise((res) => ws.once('drain', res)));
  let mode = null; // 'ts-mux' | 'raw'
  let transmuxer = null;
  let muxOut = [];
  let wroteMap = null;
  const results = new Array(segs.length);
  let nextWrite = 0;
  let nextFetch = 0;
  let done = 0;
  let last = 0;
  const fetchSeg = async (i) => {
    const s = segs[i];
    let buf = await fetchBuf(s.url, page, job.ctrl.signal, s.range);
    if (s.key && s.key.uri) {
      const key = await getKey(s.key.uri);
      const iv = s.key.iv ? Buffer.from(s.key.iv.replace(/^0x/i, '').padStart(32, '0'), 'hex') : (() => { const b = Buffer.alloc(16); b.writeUInt32BE(s.seq >>> 0, 12); return b; })();
      const d = crypto.createDecipheriv('aes-128-cbc', key, iv);
      buf = Buffer.concat([d.update(buf), d.final()]);
    }
    return buf;
  };
  const flushOrdered = async () => {
    while (nextWrite < segs.length && results[nextWrite]) {
      const s = segs[nextWrite];
      let buf = results[nextWrite];
      results[nextWrite] = null;
      if (!mode) {
        mode = buf[0] === 0x47 && muxjs ? 'ts-mux' : 'raw';
        onFormat(mode === 'ts-mux' || s.map || buf.slice(4, 8).toString() === 'ftyp' ? '.mp4' : buf[0] === 0x47 ? '.ts' : '.mp4');
        if (mode === 'ts-mux') {
          transmuxer = new muxjs.mp4.Transmuxer({ keepOriginalTimestamps: false });
          transmuxer.on('data', (seg) => {
            if (!job.wroteInit && seg.initSegment && seg.initSegment.byteLength) { muxOut.push(Buffer.from(seg.initSegment)); job.wroteInit = true; }
            muxOut.push(Buffer.from(seg.data));
          });
        }
      }
      if (s.map && wroteMap !== s.map.url) {
        wroteMap = s.map.url;
        await write(await fetchBuf(s.map.url, page, job.ctrl.signal, s.map.range ? (() => { const [len, off] = s.map.range.split('@'); return `bytes=${Number(off || 0)}-${Number(off || 0) + Number(len) - 1}`; })() : null));
      }
      if (mode === 'ts-mux') {
        transmuxer.push(new Uint8Array(buf));
        transmuxer.flush();
        for (const b of muxOut.splice(0)) await write(b);
      } else {
        await write(buf);
      }
      job.received += buf.length;
      nextWrite++;
    }
  };
  try {
    const worker = async () => {
      while (nextFetch < segs.length) {
        const i = nextFetch++;
        if (job.ctrl.signal.aborted) throw new Error('abgebrochen');
        let err = null;
        for (let a = 0; a < 3; a++) {
          try { results[i] = await fetchSeg(i); err = null; break; } catch (e) { err = e; if (job.ctrl.signal.aborted) break; await new Promise((r) => setTimeout(r, 800 * (a + 1))); }
        }
        if (err) throw err;
        done++;
        job.segDone++;
        job.fetched = (job.fetched || 0) + results[i].length;
        // Gesamtgrösse schätzen: Durchschnitt pro Segment × Anzahl Segmente
        job.total = Math.round(job.fetched / job.segDone * job.segTotal);
        await flushOrdered();
        if (Date.now() - last > 400) { last = Date.now(); report(job, { state: 'progressing' }); }
      }
    };
    job.segTotal += segs.length;
    await Promise.all([worker(), worker(), worker(), worker()]);
    await flushOrdered();
  } finally {
    await new Promise((res) => ws.end(res));
  }
  if (mode === 'ts-mux' && !job.wroteInit) throw new Error('UMPACKEN_FEHLGESCHLAGEN');
}

async function download(wcId, itemId, variantIndex) {
  const t = tabs.get(wcId);
  const item = t && [...t.items.values()].find((x) => x.id === itemId);
  if (!item) throw new Error('Video nicht mehr gefunden – lade die Seite neu');
  const dir = app.getPath('downloads');
  fs.mkdirSync(dir, { recursive: true });
  const page = pageInfo(wcId);
  const title = safeName(page.title || item.title || new URL(item.url).pathname.split('/').pop());
  const id = nextId();
  const job = { id, url: item.url, ctrl: new AbortController(), received: 0, total: item.size || 0, segDone: 0, segTotal: 0, wroteInit: false };
  jobs.set(id, job);
  (async () => {
    try {
      if (item.kind === 'file') {
        job.out = uniquePath(dir, title, extFromMime(item.mime, item.url));
        job.part = job.out + '.part';
        report(job, { state: 'progressing' });
        await downloadFile(job, item);
        fs.renameSync(job.part, job.out);
      } else {
        if (item.drm) throw new Error('Dieser Stream ist mit DRM geschützt');
        if (item.live) throw new Error('Livestreams werden nicht unterstützt');
        const v = item.variants[Math.max(0, Math.min(item.variants.length - 1, variantIndex || 0))];
        const q = v.height ? ` ${v.height}p` : '';
        job.out = uniquePath(dir, title + q, '.mp4');
        job.part = job.out + '.part';
        report(job, { state: 'progressing' });
        let ext = '.mp4';
        try {
          await downloadPlaylist(job, v.url, item.page, job.part, (e) => { ext = e; });
        } catch (err) {
          if (String(err.message) !== 'UMPACKEN_FEHLGESCHLAGEN') throw err;
          // Umpacken ging nicht: nochmals roh als .ts speichern
          job.received = 0; job.segDone = 0; job.segTotal = 0; job.fetched = 0; job.wroteInit = false;
          const saveMux = muxjs; muxjs = null;
          try { await downloadPlaylist(job, v.url, item.page, job.part, (e) => { ext = e; }); } finally { muxjs = saveMux; }
        }
        if (ext !== '.mp4') { const o = job.out.replace(/\.mp4$/, ext); job.out = fs.existsSync(o) ? uniquePath(dir, path.basename(o, ext), ext) : o; }
        fs.renameSync(job.part, job.out);
        if (v.audioUrl) {
          // Getrennte Tonspur: als eigene Datei daneben (ohne Neukodierung lässt sie sich nicht einbetten)
          const aJob = { ...job, received: 0, segDone: 0, segTotal: 0, fetched: 0, wroteInit: false };
          let aext = '.m4a';
          const aPart = job.out.replace(/\.(mp4|ts)$/, '') + ' (Ton).part';
          await downloadPlaylist(aJob, v.audioUrl, item.page, aPart, (e) => { aext = e === '.ts' ? '.ts' : '.m4a'; });
          const aOut = uniquePath(dir, path.basename(job.out).replace(/\.(mp4|ts)$/, '') + ' (Ton)', aext);
          fs.renameSync(aPart, aOut);
          job.audioOut = aOut;
        }
      }
      job.total = job.received;
      report(job, { state: 'completed', audioPath: job.audioOut || null });
    } catch (err) {
      try { if (job.part) fs.rmSync(job.part, { force: true }); } catch (_) { /* egal */ }
      const cancelled = job.ctrl.signal.aborted;
      if (process.env.LUMEN_SELFTEST) console.log('[media] Download-Fehler', String(err && err.stack || err));
      report(job, { state: cancelled ? 'cancelled' : 'interrupted', error: cancelled ? null : String(err && err.message || err) });
    } finally {
      jobs.delete(id);
    }
  })();
  return id;
}
function cancel(id) {
  const j = jobs.get(id);
  if (!j) return false;
  j.ctrl.abort();
  return true;
}

function init(o) {
  ses = o.session;
  send = o.send;
  nextId = o.nextId || nextId;
  hub.observe('media', onEvent);
  hub.setDemand('media', ['onBeforeRequest', 'onHeadersReceived']);
  app.on('web-contents-created', (_e, wc) => wc.once('destroyed', () => tabs.delete(wc.id)));
}

module.exports = { init, list, download, cancel, parseM3u8 };
