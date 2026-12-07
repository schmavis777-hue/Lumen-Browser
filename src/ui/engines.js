// Suchmaschinen. %s wird durch die Suchanfrage ersetzt. kw = Kürzel in der Adresszeile ("yt katzen").
window.LUMEN_ENGINES = {
  google:     { name: 'Google',      url: 'https://www.google.com/search?q=%s',              color: '#4285f4', letter: 'G', domain: 'google.com',      kw: 'g' },
  bing:       { name: 'Bing',        url: 'https://www.bing.com/search?q=%s',                color: '#0c8484', letter: 'B', domain: 'bing.com',        kw: 'b' },
  duckduckgo: { name: 'DuckDuckGo',  url: 'https://duckduckgo.com/?q=%s',                    color: '#de5833', letter: 'D', domain: 'duckduckgo.com',  kw: 'd' },
  brave:      { name: 'Brave Search',url: 'https://search.brave.com/search?q=%s',            color: '#fb542b', letter: 'B', domain: 'search.brave.com',kw: 'br' },
  ecosia:     { name: 'Ecosia',      url: 'https://www.ecosia.org/search?q=%s',              color: '#2f9e5b', letter: 'E', domain: 'ecosia.org',      kw: 'e' },
  startpage:  { name: 'Startpage',   url: 'https://www.startpage.com/do/search?query=%s',    color: '#6573ff', letter: 'S', domain: 'startpage.com',   kw: 's' },
  qwant:      { name: 'Qwant',       url: 'https://www.qwant.com/?q=%s',                     color: '#5c6bff', letter: 'Q', domain: 'qwant.com',       kw: 'q' },
  youtube:    { name: 'YouTube',     url: 'https://www.youtube.com/results?search_query=%s', color: '#ff0033', letter: '▶', domain: 'youtube.com',     kw: 'yt' },
  wikipedia:  { name: 'Wikipedia',   url: 'https://de.wikipedia.org/w/index.php?search=%s',  color: '#54595d', letter: 'W', domain: 'wikipedia.org',   kw: 'w' }
};
