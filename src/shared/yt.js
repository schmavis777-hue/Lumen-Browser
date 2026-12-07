/* Erkennt YouTube-Links. Wird von Main-Prozess, Browser-Oberfläche und Lumen Player genutzt. */
(function (root) {
  'use strict';
  var HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i;
  var ID = /^[A-Za-z0-9_-]{11}$/;

  function parseTime(t) {
    if (!t) return 0;
    t = String(t);
    if (/^\d+$/.test(t)) return +t;
    var m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  }

  // allowId: reine 11-stellige Video-ID akzeptieren (nur im Player-Eingabefeld sinnvoll)
  function parse(input, allowId) {
    if (!input) return null;
    var s = String(input).trim();
    if (allowId && ID.test(s)) return { id: s };
    var u;
    try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch (e) { return null; }
    if (!HOSTS.test(u.hostname)) return null;
    var host = u.hostname.replace(/^(www|m|music)\./i, '');
    var parts = u.pathname.split('/').filter(Boolean);
    var id = null;
    if (host === 'youtu.be') id = parts[0];
    else if (parts[0] === 'watch') id = u.searchParams.get('v');
    else if (['shorts', 'embed', 'live', 'v'].indexOf(parts[0]) >= 0) id = parts[1];
    if (id && !ID.test(id)) id = null;
    var list = u.searchParams.get('list');
    var t = parseTime(u.searchParams.get('t') || u.searchParams.get('start'));
    if (!id && !(list && parts[0] === 'playlist')) return null;
    var r = {};
    if (id) r.id = id;
    if (list && /^[A-Za-z0-9_-]{10,}$/.test(list)) r.list = list;
    if (t) r.t = t;
    return r;
  }

  var api = { parse: parse, parseTime: parseTime };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LumenYTParse = api;
})(typeof self !== 'undefined' ? self : this);
