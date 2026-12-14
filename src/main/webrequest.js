'use strict';
// Zentrale Stelle für session.webRequest im Browser-Profil.
// Electron erlaubt pro Ereignis nur einen Listener – und sobald die App selbst Listener hat, bekommen
// Erweiterungen keine chrome.webRequest-Ereignisse mehr. Darum läuft alles hier durch:
// - Lumen selbst (Werbeblocker, Google-Login) hängt sich als "Handler" an die blockierenden Ereignisse
// - Erweiterungen bekommen Ereignisse als Beobachter (siehe extensions.js / ext-preload.js)
// Tempo: Jeder registrierte Listener schickt jede passende Anfrage durch den Hauptprozess. Darum wird
// ein Ereignis nur registriert, wenn es jemand braucht, und so eng gefiltert wie möglich.

const BLOCKING = ['onBeforeRequest', 'onBeforeSendHeaders', 'onHeadersReceived'];
const OBSERVE_ONLY = ['onSendHeaders', 'onResponseStarted', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred'];
const handlers = { onBeforeRequest: [], onBeforeSendHeaders: [], onHeadersReceived: [] }; // { fn, urls }
const observers = new Map(); // Name → Funktion (z. B. 'ext' für Erweiterungen, 'media' für den Video-Downloader)
const demandBy = new Map(); // Name → Set der beobachteten Ereignisse
let demand = {}; // Ereignis → true, wenn irgendein Beobachter es braucht
let ses = null;
const registered = {}; // Ereignis → Filter-Schlüssel

// Grobe Vorauswahl nach URL-Muster ('<all_urls>' oder 'https://host/*'), passend zu Electrons Filter
function urlOk(urls, url) {
  if (!urls || urls.includes('<all_urls>')) return true;
  return urls.some((p) => {
    const m = /^(\*|https?):\/\/([^/]+)\//.exec(p);
    if (!m) return true;
    try {
      const u = new URL(url);
      if (m[1] !== '*' && u.protocol !== m[1] + ':') return false;
      return m[2] === '*' || u.hostname === m[2] || (m[2].startsWith('*.') && (u.hostname === m[2].slice(2) || u.hostname.endsWith(m[2].slice(1))));
    } catch (_) { return false; }
  });
}

function emit(event, details) {
  if (!demand[event]) return;
  for (const [name, fn] of observers) {
    const want = demandBy.get(name);
    if (!want || !want.has(event)) continue;
    try { fn(event, details); } catch (err) { console.error('[webrequest]', name, event, err); }
  }
}

// Blockierende Kette: jeder Handler bekommt (details, next) und ruft next(antwort) genau einmal.
// Eine Antwort mit cancel/redirectURL beendet die Kette; geänderte Header werden weitergereicht.
function runChain(event, details, done) {
  const list = handlers[event].filter((h) => urlOk(h.urls, details.url));
  let i = 0;
  const acc = {};
  const step = (res) => {
    if (res && typeof res === 'object') {
      if (res.cancel || res.redirectURL) return done(res);
      if (res.requestHeaders) { details.requestHeaders = res.requestHeaders; acc.requestHeaders = res.requestHeaders; }
      if (res.responseHeaders) { details.responseHeaders = res.responseHeaders; acc.responseHeaders = res.responseHeaders; }
      if (res.statusLine) acc.statusLine = res.statusLine;
    }
    if (i >= list.length) return done(acc);
    const h = list[i++];
    let called = false;
    try {
      h.fn(details, (r) => { if (called) return; called = true; step(r); });
    } catch (err) {
      console.error('[webrequest]', event, err);
      if (!called) { called = true; step(null); }
    }
  };
  step(null);
}

function filterFor(event) {
  if (demand[event]) return ['<all_urls>'];
  const urls = [];
  for (const h of handlers[event] || []) {
    if (!h.urls || h.urls.includes('<all_urls>')) return ['<all_urls>'];
    urls.push(...h.urls);
  }
  return urls.length ? [...new Set(urls)] : null;
}

function refresh() {
  if (!ses) return;
  for (const event of BLOCKING.concat(OBSERVE_ONLY)) {
    const urls = filterFor(event);
    const key = urls ? urls.join(' ') : '';
    if (registered[event] === key) continue;
    registered[event] = key;
    if (!urls) { ses.webRequest[event](null); continue; }
    const filter = { urls };
    if (event === 'onBeforeRequest' || event === 'onHeadersReceived') {
      ses.webRequest[event](filter, (d, cb) => { emit(event, d); runChain(event, d, cb); });
    } else if (event === 'onBeforeSendHeaders') {
      ses.webRequest[event](filter, (d, cb) => runChain(event, d, (res) => { emit(event, d); cb(res); }));
    } else {
      ses.webRequest[event](filter, (d) => emit(event, d));
    }
  }
}

function install(s) { ses = s; refresh(); }
// urls: optionale Einschränkung, z. B. ['https://accounts.google.com/*']
function addHandler(event, fn, urls) { handlers[event].push({ fn, urls: urls || null }); refresh(); }
function removeHandler(event, fn) { handlers[event] = handlers[event].filter((h) => h.fn !== fn); refresh(); }
function observe(name, fn) { observers.set(name, fn); }
function setDemand(name, events) {
  demandBy.set(name, new Set(events || []));
  const next = {};
  for (const set of demandBy.values()) for (const e of set) next[e] = true;
  const changed = BLOCKING.concat(OBSERVE_ONLY).some((e) => !!next[e] !== !!demand[e]);
  demand = next;
  if (changed) refresh();
}

module.exports = { install, addHandler, removeHandler, observe, setDemand };
