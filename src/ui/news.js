// News: RSS/Atom laden (über den Main-Prozess, damit es keine CORS-Probleme gibt), parsen, zwischenspeichern
(function () {
  'use strict';

  const DEFAULT_FEEDS = [
    { id: 'srf',        name: 'SRF News',     url: 'https://www.srf.ch/news/bnf/rss/1646',            cat: 'Schweiz', enabled: true },
    { id: '20min',      name: '20 Minuten',   url: 'https://partner-feeds.20min.ch/rss/20minuten',    cat: 'Schweiz', enabled: true },
    { id: 'nzz',        name: 'NZZ',          url: 'https://www.nzz.ch/recent.rss',                   cat: 'Schweiz', enabled: true },
    { id: 'tagesschau', name: 'tagesschau',   url: 'https://www.tagesschau.de/index~rss2.xml',        cat: 'Welt',    enabled: true },
    { id: 'bbc',        name: 'BBC World',    url: 'https://feeds.bbci.co.uk/news/world/rss.xml',     cat: 'Welt',    enabled: true },
    { id: 'heise',      name: 'heise online', url: 'https://www.heise.de/rss/heise-top-atom.xml',     cat: 'Tech',    enabled: true },
    { id: 'verge',      name: 'The Verge',    url: 'https://www.theverge.com/rss/index.xml',          cat: 'Tech',    enabled: true }
  ];

  // Vorschläge zum schnellen Hinzufügen in den Einstellungen
  const PRESETS = [
    { name: 'Spiegel',        url: 'https://www.spiegel.de/schlagzeilen/index.rss',         cat: 'Welt' },
    { name: 'ZEIT Online',    url: 'https://newsfeed.zeit.de/index',                         cat: 'Welt' },
    { name: 'The Guardian',   url: 'https://www.theguardian.com/world/rss',                  cat: 'Welt' },
    { name: 'Golem',          url: 'https://rss.golem.de/rss.php?feed=RSS2.0',               cat: 'Tech' },
    { name: 't3n',            url: 'https://t3n.de/rss.xml',                                 cat: 'Tech' },
    { name: 'Ars Technica',   url: 'https://feeds.arstechnica.com/arstechnica/index',        cat: 'Tech' },
    { name: 'Hacker News',    url: 'https://hnrss.org/frontpage',                            cat: 'Tech' },
    { name: 'kicker',         url: 'https://newsfeed.kicker.de/news/aktuell',                cat: 'Sport' },
    { name: 'SRF Sport',      url: 'https://www.srf.ch/sport/bnf/rss/718',                   cat: 'Sport' },
    { name: 'NASA',           url: 'https://www.nasa.gov/news-release/feed/',                cat: 'Wissen' },
    { name: 'Spektrum',       url: 'https://www.spektrum.de/alias/rss/spektrum-de-rss-feed/996406', cat: 'Wissen' }
  ];

  const TTL = 15 * 60 * 1000;
  const cacheKey = (url) => 'lumen:news:' + url;

  const text = (el) => (el ? (el.textContent || '').trim() : '');
  const first = (node, names) => {
    for (const n of names) {
      const el = node.getElementsByTagName(n)[0];
      if (el) return el;
    }
    return null;
  };
  const cleanHTML = (s) => {
    if (!s) return { text: '', img: null };
    const doc = new DOMParser().parseFromString(s, 'text/html');
    const img = doc.querySelector('img[src]');
    return { text: (doc.body.textContent || '').replace(/\s+/g, ' ').trim(), img: img ? img.getAttribute('src') : null };
  };
  const goodURL = (u) => /^https?:\/\//i.test(u || '') && !/\/undefined$/.test(u);

  function parse(xmlText, feed) {
    const xml = new DOMParser().parseFromString(xmlText, 'text/xml');
    if (xml.getElementsByTagName('parsererror').length) throw new Error('Kein gültiger Feed');
    const nodes = [...xml.getElementsByTagName('item')];
    const atom = !nodes.length;
    const list = atom ? [...xml.getElementsByTagName('entry')] : nodes;
    const items = [];
    for (const n of list) {
      let link = '';
      if (atom) {
        const links = [...n.getElementsByTagName('link')];
        const l = links.find((x) => (x.getAttribute('rel') || 'alternate') === 'alternate') || links[0];
        link = l ? l.getAttribute('href') : '';
      } else {
        link = text(first(n, ['link'])) || text(first(n, ['guid']));
      }
      if (!goodURL(link)) continue;
      const title = cleanHTML(text(first(n, ['title']))).text;
      if (!title) continue;
      const rawDesc = text(first(n, ['description', 'summary', 'content:encoded', 'content']));
      const desc = cleanHTML(rawDesc);
      let img = null;
      for (const tag of ['media:thumbnail', 'media:content', 'enclosure']) {
        const els = [...n.getElementsByTagName(tag)];
        const hit = els.find((e) => {
          const t = e.getAttribute('type') || '', med = e.getAttribute('medium') || '';
          return e.getAttribute('url') && (tag !== 'enclosure' || /^image\//.test(t)) && (tag !== 'media:content' || !t || /^image\//.test(t) || med === 'image');
        });
        if (hit) { img = hit.getAttribute('url'); break; }
      }
      if (!img) {
        const enc = text(first(n, ['content:encoded']));
        img = desc.img || (enc ? cleanHTML(enc).img : null);
      }
      if (img && img.startsWith('//')) img = 'https:' + img;
      if (!goodURL(img)) img = null;
      const dateStr = text(first(n, ['pubDate', 'published', 'updated', 'dc:date']));
      const d = dateStr ? new Date(dateStr) : null;
      items.push({
        title,
        link,
        img,
        summary: desc.text.length > 220 ? desc.text.slice(0, 217).replace(/\s+\S*$/, '') + ' …' : desc.text,
        date: d && !isNaN(d) ? d.getTime() : 0,
        source: feed.name,
        cat: feed.cat || 'Allgemein'
      });
    }
    return items;
  }

  async function loadFeed(feed, fetchText, force) {
    try {
      const c = JSON.parse(localStorage.getItem(cacheKey(feed.url)) || 'null');
      if (!force && c && Date.now() - c.ts < TTL) return c.items;
    } catch (_) { /* kein Cache */ }
    const xml = await fetchText(feed.url);
    const items = parse(xml, feed);
    try { localStorage.setItem(cacheKey(feed.url), JSON.stringify({ ts: Date.now(), items })); } catch (_) { /* voll */ }
    return items;
  }

  async function load(feeds, fetchText, opts = {}) {
    const per = opts.perFeed || 8;
    const errors = [];
    const results = await Promise.all(feeds.map((f) =>
      loadFeed(f, fetchText, opts.force).then((items) => items.slice(0, per)).catch((e) => {
        errors.push({ feed: f, message: String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') });
        try {
          const c = JSON.parse(localStorage.getItem(cacheKey(f.url)) || 'null');
          return c ? c.items.slice(0, per) : [];
        } catch (_) { return []; }
      })
    ));
    const seen = new Set();
    const items = results.flat().filter((it) => (seen.has(it.link) ? false : seen.add(it.link)));
    items.sort((a, b) => b.date - a.date);
    return { items, errors };
  }

  function ago(ts) {
    if (!ts) return '';
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'gerade eben';
    if (m < 60) return `vor ${m} Min.`;
    const h = Math.round(m / 60);
    if (h < 24) return `vor ${h} Std.`;
    const d = Math.round(h / 24);
    return d === 1 ? 'gestern' : `vor ${d} Tagen`;
  }

  window.LumenNews = { DEFAULT_FEEDS, PRESETS, parse, load, ago };
})();
