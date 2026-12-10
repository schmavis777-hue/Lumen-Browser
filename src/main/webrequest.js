'use strict';
// Zentrale Stelle für session.webRequest im Browser-Profil.
// Electron erlaubt pro Ereignis nur einen Listener – und sobald die App selbst Listener hat, bekommen
// Erweiterungen keine chrome.webRequest-Ereignisse mehr. Darum läuft alles hier durch:
// - Lumen selbst (Werbeblocker, Google-Login) hängt sich als "Handler" an die blockierenden Ereignisse
// - Erweiterungen bekommen alle Ereignisse als Beobachter (siehe extensions.js / ext-preload.js)

const handlers = { onBeforeRequest: [], onBeforeSendHeaders: [], onHeadersReceived: [] };
const observers = new Set();

function emit(event, details) {
  for (const fn of observers) {
    try { fn(event, details); } catch (err) { console.error('[webrequest]', event, err); }
  }
}

// Blockierende Kette: jeder Handler bekommt (details, next) und ruft next(antwort) genau einmal.
// Eine Antwort mit cancel/redirectURL beendet die Kette; geänderte Header werden weitergereicht.
function runChain(event, details, done) {
  const list = handlers[event];
  let i = 0;
  let acc = {};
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
      h(details, (r) => { if (called) return; called = true; step(r); });
    } catch (err) {
      console.error('[webrequest]', event, err);
      if (!called) { called = true; step(null); }
    }
  };
  step(null);
}

function install(ses) {
  const all = { urls: ['<all_urls>'] };
  ses.webRequest.onBeforeRequest(all, (d, cb) => {
    emit('onBeforeRequest', d);
    runChain('onBeforeRequest', d, cb);
  });
  ses.webRequest.onBeforeSendHeaders(all, (d, cb) => {
    runChain('onBeforeSendHeaders', d, (res) => {
      emit('onBeforeSendHeaders', d);
      cb(res);
    });
  });
  ses.webRequest.onSendHeaders(all, (d) => emit('onSendHeaders', d));
  ses.webRequest.onHeadersReceived(all, (d, cb) => {
    emit('onHeadersReceived', d);
    runChain('onHeadersReceived', d, cb);
  });
  ses.webRequest.onResponseStarted(all, (d) => emit('onResponseStarted', d));
  ses.webRequest.onBeforeRedirect(all, (d) => emit('onBeforeRedirect', d));
  ses.webRequest.onCompleted(all, (d) => emit('onCompleted', d));
  ses.webRequest.onErrorOccurred(all, (d) => emit('onErrorOccurred', d));
}

function addHandler(event, fn) { handlers[event].push(fn); }
function observe(fn) { observers.add(fn); return () => observers.delete(fn); }

module.exports = { install, addHandler, observe };
