/* Lumen – Sprachumschaltung Deutsch / English
   Der Code ist auf Deutsch geschrieben. Ist Englisch aktiv, übersetzt dieses Modul jeden sichtbaren
   Text (Textknoten sowie title / placeholder / aria-label) beim Einfügen ins Dokument – auch
   Menüs, Hinweise und Panels, die erst später entstehen. Zurück auf Deutsch werden die Originale
   wiederhergestellt. Genutzt von der Browser-Oberfläche und vom Lumen Player. */
(function (root) {
  'use strict';

  const EN = {
    // ---------- Allgemein ----------
    'Abbrechen': 'Cancel', 'Speichern': 'Save', 'Löschen': 'Delete', 'Entfernen': 'Remove', 'Öffnen': 'Open',
    'Bearbeiten': 'Edit', 'Hinzufügen': 'Add', 'Schliessen': 'Close', 'Rückgängig': 'Undo', 'Anzeigen': 'Show',
    'Aktiv': 'On', 'Aus': 'Off', 'Lädt': 'Loading', 'Lädt …': 'Loading …', 'Fehler': 'Error', 'Standard': 'Default',
    'Installieren': 'Install', 'Installiert': 'Installed', 'Status': 'Status', 'Name': 'Name', 'Adresse': 'Address',
    'Kategorie': 'Category', 'Hintergrund': 'Background', 'Design': 'Theme', 'System': 'System', 'Zoom': 'Zoom',
    'Info': 'Info', 'Bild': 'Picture', 'Format': 'Format', 'Liste': 'List', 'Karten': 'Cards', 'Ansicht': 'View',
    'Heute': 'Today', 'Gestern': 'Yesterday', 'oder': 'or', 'Über': 'About', 'Fertig': 'Done',
    'Pausiert': 'Paused', 'Abgebrochen': 'Cancelled', 'Unterbrochen': 'Interrupted', 'Im Ordner zeigen': 'Show in folder',
    'Leer': 'Empty', 'Tabs': 'Tabs', 'Menü': 'Menu', 'Position': 'Position', 'Wiedergabe': 'Playback',

    // ---------- Werkzeugleiste & Tabs ----------
    'Neuer Tab': 'New tab', 'Zurück': 'Back', 'Vorwärts': 'Forward', 'Neu laden': 'Reload', 'Startseite': 'Home',
    'Laden stoppen': 'Stop loading', 'Tab schliessen': 'Close tab', 'Tab stummschalten': 'Mute tab', 'Ton einschalten': 'Unmute',
    'Neuer Tab rechts': 'New tab to the right', 'Duplizieren': 'Duplicate', 'Als Lesezeichen speichern': 'Add to bookmarks',
    'Andere Tabs schliessen': 'Close other tabs', 'Tabs rechts schliessen': 'Close tabs to the right',
    'Geschlossenen Tab öffnen': 'Reopen closed tab', 'Suchen oder Adresse eingeben': 'Search or enter address',
    'Adresse und Suche': 'Address and search', 'Suchmaschine wählen': 'Choose search engine', 'Suchmaschine': 'Search engine',
    'Zu Lumen hinzufügen': 'Add to Lumen', 'In Lumen abspielen': 'Play in Lumen',
    'Dieses Video im Lumen Player abspielen': 'Play this video in Lumen Player',
    'Lesezeichen': 'Bookmarks', 'Lesezeichen setzen': 'Bookmark this page', 'Lesezeichen bearbeiten': 'Edit bookmark',
    'Downloads': 'Downloads', 'Lumen Player': 'Lumen Player', 'Lumen Browser': 'Lumen Browser',
    'Zoom zurücksetzen': 'Reset zoom', 'Verbindung ist sicher (HTTPS)': 'Connection is secure (HTTPS)',
    'Nicht sicher – unverschlüsselte Verbindung': 'Not secure – unencrypted connection',
    'Weitere Lesezeichen': 'More bookmarks', 'Auf Seite suchen': 'Find on page', 'Auf Seite suchen …': 'Find on page …',
    'Keine Treffer': 'No matches', 'Vorheriger': 'Previous', 'Nächster': 'Next',

    // ---------- Menü ----------
    'Verlauf': 'History', 'Erweiterungen': 'Extensions', 'Einstellungen': 'Settings', 'Entwicklertools': 'Developer tools',
    'Im Standardbrowser öffnen': 'Open in default browser', 'Seite im Standardbrowser öffnen': 'Open page in default browser',
    'Suchen mit': 'Search with', 'Suchmaschinen verwalten': 'Manage search engines', 'Vollbild': 'Full screen',
    'In neuem Tab öffnen': 'Open in new tab', 'Adresse kopieren': 'Copy address', 'Zum Schnellzugriff': 'Add to quick access',
    'Aus Schnellzugriff entfernen': 'Remove from quick access', 'Lesezeichen hinzufügen …': 'Add bookmark …',
    'Lesezeichen verwalten': 'Manage bookmarks', 'Lesezeichenleiste ausblenden': 'Hide bookmarks bar',
    'Optionen': 'Options', 'Deaktivieren': 'Disable', 'Erweiterungen verwalten': 'Manage extensions',
    'Aus HTML importieren (Chrome, Edge, Firefox)': 'Import from HTML (Chrome, Edge, Firefox)', 'Als HTML exportieren': 'Export as HTML',
    'Import / Export': 'Import / export',

    // ---------- Startseite ----------
    'Willkommen bei Lumen': 'Welcome to Lumen', 'Guten Morgen': 'Good morning', 'Schönen Mittag': 'Good afternoon',
    'Guten Nachmittag': 'Good afternoon', 'Guten Abend': 'Good evening', 'Gute Nacht': 'Good night',
    'Suchen': 'Search', 'News': 'News', 'Alle': 'All', 'Aktualisieren': 'Refresh', 'Anpassen': 'Customize',
    'Verknüpfung hinzufügen': 'Add shortcut', 'Gerade keine Schlagzeilen': 'No headlines right now',
    'Die Quellen sind nicht erreichbar – bist du online?': 'The sources can’t be reached – are you online?',
    'Versuche es gleich noch einmal.': 'Try again in a moment.', 'Keine Quellen aktiv': 'No sources active',
    'Füge unter „Anpassen“ deine Lieblings-News hinzu.': 'Add your favourite news under “Customize”.',
    'Schweiz': 'Switzerland', 'Welt': 'World', 'Tech': 'Tech', 'Sport': 'Sports', 'Wissen': 'Science',
    'Wirtschaft': 'Business', 'Allgemein': 'General', 'gerade eben': 'just now', 'gestern': 'yesterday',

    // ---------- Fehlerseite ----------
    'Seite nicht erreichbar': 'Page not reachable', 'Seite nicht gefunden': 'Page not found',
    'Keine Internetverbindung': 'No internet connection', 'Verbindung abgelehnt': 'Connection refused',
    'Zeitüberschreitung': 'Timed out', 'Zertifikat ungültig': 'Invalid certificate', 'Zertifikat abgelaufen': 'Certificate expired',
    'Diese Seite ist abgestürzt': 'This page crashed', 'Die Seite ist abgestürzt.': 'The page crashed.',
    'Erneut versuchen': 'Try again', 'Stattdessen suchen': 'Search instead',
    'Prüfe dein WLAN oder Netzwerkkabel und versuche es erneut.': 'Check your Wi-Fi or network cable and try again.',
    'Der Name konnte nicht aufgelöst werden.': 'The name could not be resolved.',
    'Die Verbindung ist nicht sicher. Lumen hat die Seite zu deinem Schutz nicht geladen.': 'The connection is not secure. Lumen didn’t load the page to protect you.',
    'Das Sicherheitszertifikat dieser Seite ist abgelaufen.': 'This page’s security certificate has expired.',
    'Lade sie neu, um es noch einmal zu versuchen.': 'Reload it to try again.',

    // ---------- Lesezeichen ----------
    'Lesezeichen hinzufügen': 'Add bookmark', 'Lesezeichen gespeichert': 'Bookmark saved', 'Lesezeichen entfernt': 'Bookmark removed',
    'Auf der Startseite im Schnellzugriff zeigen': 'Show in quick access on the start page',
    'Diese Seite kann nicht als Lesezeichen gespeichert werden': 'This page can’t be bookmarked',
    'Lesezeichenleiste eingeblendet': 'Bookmarks bar shown', 'Keine neuen Lesezeichen gefunden': 'No new bookmarks found',
    'Lesezeichen durchsuchen': 'Search bookmarks', 'Nichts gefunden': 'Nothing found', 'Noch keine Lesezeichen': 'No bookmarks yet',
    'Klicke auf den Stern in der Adresszeile oder importiere deine Lesezeichen aus Chrome, Edge oder Firefox.': 'Click the star in the address bar or import your bookmarks from Chrome, Edge or Firefox.',
    'Lesezeichen erscheinen hier – klicke auf den Stern in der Adresszeile oder drücke Strg+D.': 'Bookmarks show up here – click the star in the address bar or press Ctrl+D.',
    'Im Schnellzugriff': 'In quick access',

    // ---------- Verlauf & Downloads ----------
    'Verlauf durchsuchen': 'Search history', 'Noch kein Verlauf': 'No history yet', 'Verlauf löschen?': 'Clear history?',
    'Verlauf löschen': 'Clear history', 'Verlauf gelöscht': 'History cleared',
    'Der gesamte Browserverlauf wird entfernt. Lesezeichen bleiben erhalten.': 'Your entire browsing history will be removed. Bookmarks are kept.',
    'Noch keine Downloads': 'No downloads yet', 'Heruntergeladene Dateien erscheinen hier.': 'Downloaded files show up here.',
    'Das lässt sich nicht rückgängig machen.': 'This can’t be undone.',

    // ---------- Erweiterungen ----------
    'Werbeblocker': 'Ad blocker',
    'Videos auf dieser Seite herunterladen': 'Download videos on this page', 'Videos herunterladen': 'Download videos',
    'Videos auf dieser Seite': 'Videos on this page', 'Auf dieser Seite wurde kein Video gefunden': 'No video found on this page',
    'Stream mit DRM-Schutz – nicht möglich': 'DRM-protected stream – not possible', 'Livestream – nicht möglich': 'Live stream – not possible',
    'Downloads anzeigen': 'Show downloads', 'Abbrechen': 'Cancel',
    'Video-Downloader': 'Video downloader', 'Video-Downloader – auf dieser Seite noch kein Video gefunden': 'Video downloader – no video found on this page yet',
    'Noch kein Video gefunden – starte das Video auf der Seite': 'No video found yet – start the video on the page',
    'Nicht möglich: YouTube, Netflix & Co. (DRM), Livestreams': 'Not possible: YouTube, Netflix & co. (DRM), live streams',
    'System': 'System', 'Hardwarebeschleunigung': 'Hardware acceleration',
    'Die Grafikkarte zeichnet die Seiten. Bleiben Websites weiss oder flackern sie, schalte das aus. Wirkt nach einem Neustart von Lumen.': 'The graphics card draws pages. If websites stay white or flicker, turn this off. Takes effect after restarting Lumen.',
    'Wird nach einem Neustart von Lumen wirksam': 'Takes effect after restarting Lumen', 'Erweiterung hinzufügen': 'Add extension', 'Nach Updates suchen': 'Check for updates',
    'Eingebaut, mit den Filterlisten von uBlock Origin und EasyList (Werbung und Tracker). Er ersetzt Werbeblocker-Erweiterungen, die in Lumen nicht laufen können (uBlock Origin Lite, AdGuard, Adblock Plus).':
      'Built in, using the uBlock Origin and EasyList filter lists (ads and trackers). It replaces ad blocker extensions that can’t run in Lumen (uBlock Origin Lite, AdGuard, Adblock Plus).',
    'Öffne den': 'Open the', 'und klicke bei einer Erweiterung auf': 'and click', '„Hinzufügen“': '“Add”',
    '– genau wie in Chrome. Oder füge hier den Link ein.': 'on any extension – just like in Chrome. Or paste the link here.',
    'Klicke in der Werkzeugleiste auf das Symbol einer Erweiterung für ihr Menü, mit Rechtsklick gibt es Optionen. Erweiterungen können Tabs öffnen, Kontextmenü-Einträge hinzufügen und Badges anzeigen. Store-Erweiterungen werden automatisch aktualisiert.':
      'Click an extension’s icon in the toolbar for its menu; right-click for options. Extensions can open tabs, add context menu entries and show badges. Store extensions update automatically.',
    'Beliebt: Dark Reader, Bitwarden, Google Übersetzer, Grammarly.': 'Popular: Dark Reader, Bitwarden, Google Translate, Grammarly.',
    'Werbung und Tracker blockieren': 'Block ads and trackers', 'Ausgeschaltet auf:': 'Turned off on:', 'Wieder einschalten': 'Turn back on',
    'Filterlisten werden geladen …': 'Loading filter lists …', 'Filterlisten konnten nicht geladen werden': 'Filter lists could not be loaded',
    'Filterlisten konnten nicht geladen werden – prüfe die Internetverbindung': 'Filter lists could not be loaded – check your internet connection',
    'Werbeblocker: Filterlisten konnten nicht geladen werden': 'Ad blocker: filter lists could not be loaded',
    'Werbeblocker: Filterlisten werden geladen …': 'Ad blocker: loading filter lists …', 'Werbeblocker ist aus': 'Ad blocker is off',
    'Werbeblocker ist auf dieser Website aus': 'Ad blocker is off on this site', 'Überall ausschalten': 'Turn off everywhere',
    'Werbeblocker einschalten': 'Turn on ad blocker', 'Erweiterungen sind auf dem neuesten Stand': 'Extensions are up to date',
    'Installiere Erweiterungen aus dem': 'Install extensions from the', 'Chrome Web Store': 'Chrome Web Store',
    ': Öffne eine Erweiterung im Store und klicke in der Adresszeile auf': ': open an extension in the store and click',
    '– oder füge den Link hier ein.': 'in the address bar – or paste the link here.', '„Zu Lumen hinzufügen“': '“Add to Lumen”',
    'Chrome Web Store öffnen': 'Open Chrome Web Store', 'Entpackt laden': 'Load unpacked', 'Entpackt': 'Unpacked',
    'Noch keine Erweiterungen': 'No extensions yet', 'Tipp: Starte mit einem Werbeblocker.': 'Tip: start with an ad blocker.',
    'Die Erweiterung und ihre Daten werden aus Lumen entfernt.': 'The extension and its data will be removed from Lumen.',
    'Erweiterung wird aus dem Chrome Web Store geladen …': 'Downloading extension from the Chrome Web Store …',
    'Lumen nutzt die Erweiterungs-Schnittstelle von Electron. Werbeblocker (z. B. uBlock Origin Lite), Passwort-Manager-Ausfüllen, Dark-Reader, Übersetzer und Inhalts-Skripte laufen meist gut. Erweiterungen, die stark auf Chrome-Tabs, Lesezeichen- oder Konto-APIs angewiesen sind, funktionieren teilweise nicht.':
      'Lumen uses Electron’s extension support. Ad blockers (e.g. uBlock Origin Lite), password manager autofill, Dark Reader, translators and content scripts usually work well. Extensions that rely heavily on Chrome’s tabs, bookmarks or account APIs may only partly work.',
    'Keine gültige Erweiterungs-ID gefunden. Füge den Link aus dem Chrome Web Store ein.': 'No valid extension ID found. Paste the link from the Chrome Web Store.',
    'Leere Antwort – die Erweiterung ist evtl. nicht (mehr) im Store verfügbar.': 'Empty response – the extension may no longer be available in the store.',
    'Unbekanntes Paketformat – ist die Erweiterung noch im Store verfügbar?': 'Unknown package format – is the extension still in the store?',
    'Das Paket enthält kein gültiges manifest.json.': 'The package doesn’t contain a valid manifest.json.',
    'Im gewählten Ordner liegt kein manifest.json.': 'The selected folder has no manifest.json.',
    'Ordner nicht gefunden': 'Folder not found',

    // ---------- Einstellungen ----------
    'Suche': 'Search', 'Eigene Suchmaschine – Name': 'Custom search engine – name', 'Such-URL mit %s': 'Search URL with %s',
    'Eigene Suche speichern': 'Save custom search', 'Eigene Suche': 'Custom search', 'Eigene Suche gespeichert und ausgewählt': 'Custom search saved and selected',
    'Suchvorschläge anzeigen': 'Show search suggestions', 'Während du tippst, schlägt die gewählte Suchmaschine Begriffe vor': 'While you type, the selected search engine suggests terms',
    'Tipp: Mit Kürzel direkt bei einer anderen Suchmaschine suchen, z. B.': 'Tip: use a keyword to search another engine directly, e.g.',
    'z. B. Kagi': 'e.g. Kagi', 'z. B. watson': 'e.g. watson', 'Schweiz, Tech, Sport …': 'Switzerland, Tech, Sports …',
    'Die URL muss mit https:// beginnen und %s enthalten': 'The URL must start with https:// and contain %s',
    'Darstellung': 'Appearance', 'Dunkel': 'Dark', 'Hell': 'Light', 'Akzentfarbe': 'Accent colour', 'Eigene Farbe': 'Custom colour',
    'Signalrot': 'Signal red', 'Bernstein': 'Amber', 'Violett': 'Violet', 'Ozean': 'Ocean', 'Mint': 'Mint', 'Rosa': 'Pink', 'Kreide': 'Chalk',
    'Lesezeichenleiste anzeigen': 'Show bookmarks bar', 'Lumen-Glow': 'Lumen glow', 'Aurora': 'Aurora', 'Schlicht': 'Plain',
    'Bild-URL': 'Image URL', 'Uhr und Begrüssung': 'Clock and greeting', 'Schnellzugriff': 'Quick access',
    'Lesezeichen mit „Schnellzugriff“ – sonst die ersten Lesezeichen': 'Bookmarks marked “quick access” – otherwise your first bookmarks',
    'News anzeigen': 'Show news', 'Tabs beim Start wiederherstellen': 'Restore tabs on startup', 'News anpassen': 'Customize news',
    'Meldungen pro Quelle:': 'Stories per source:', 'Keine Quellen – füge unten welche hinzu.': 'No sources – add some below.',
    'RSS- oder Atom-Feed-URL': 'RSS or Atom feed URL', 'Quelle hinzufügen': 'Add source', 'Jetzt aktualisieren': 'Refresh now',
    'News werden aktualisiert': 'Refreshing news', 'Bitte eine gültige Feed-URL (https://…) eingeben': 'Please enter a valid feed URL (https://…)',
    'Kein gültiger Feed': 'Not a valid feed',
    'YouTube-Links automatisch im Lumen Player öffnen': 'Open YouTube links in Lumen Player automatically',
    'Gilt für Links aus Suche, Lesezeichen und anderen Seiten. Auf youtube.com selbst surfst du normal weiter.': 'Applies to links from search, bookmarks and other sites. On youtube.com itself you browse as usual.',
    'Lumen Player öffnen': 'Open Lumen Player', 'Datenschutz': 'Privacy', 'Cache leeren': 'Clear cache',
    'Cookies & Websitedaten': 'Cookies & site data', 'Cache': 'Cache',
    '„Cookies & Websitedaten“ meldet dich überall ab und setzt gespeicherte Erweiterungs-Einstellungen und Website-Berechtigungen zurück.': '“Cookies & site data” signs you out everywhere and resets saved extension settings and site permissions.',
    'Tastenkürzel': 'Keyboard shortcuts', 'Neuer Tab / Tab schliessen': 'New tab / close tab', 'Nächster / vorheriger Tab': 'Next / previous tab',
    'Adresszeile': 'Address bar', 'Verlauf / Downloads': 'History / downloads', 'Zurück / Vor': 'Back / forward',
    'Sprache': 'Language', 'Sprache / Language': 'Language / Sprache',
    'Vollbild – F11 zum Beenden, Maus an den oberen Rand für die Leiste': 'Full screen – press F11 to exit, move the mouse to the top edge for the toolbar',
    'Zur Lumen-Warteschlange hinzugefügt': 'Added to the Lumen queue',

    // ---------- Lumen Player ----------
    'YouTube-Link, Playlist oder Video-ID einfügen': 'Paste a YouTube link, playlist or video ID', 'YouTube-Link': 'YouTube link',
    'Abspielen': 'Play', 'Später': 'Later', 'Zur Warteschlange': 'Add to queue', 'YouTube auf der Lumen-Bühne': 'YouTube on the Lumen stage',
    'Füge oben einen Link ein, klicke im Browser auf': 'Paste a link above, click', 'oder wähle im Rechtsklick-Menü eines YouTube-Links': 'in the browser, or choose',
    '„In Lumen abspielen“': '“Play in Lumen”', '„Im Lumen Player abspielen“': '“Play in Lumen Player” from a YouTube link’s right-click menu',
    'Videos': 'Videos', 'Shorts': 'Shorts', 'Playlists': 'Playlists', 'Startzeit ?t=': 'Start time ?t=',
    'Video lässt sich nicht abspielen': 'Video can’t be played', 'Auf YouTube öffnen': 'Open on YouTube', 'Nächstes Video': 'Next video',
    'Vorheriges Video': 'Previous video', '10 Sekunden zurück': 'Back 10 seconds', '10 Sekunden vor': 'Forward 10 seconds',
    'Stumm': 'Mute', 'Lautstärke': 'Volume', 'Restzeit umschalten': 'Toggle remaining time', 'Geschwindigkeit': 'Speed',
    'A-B-Schleife': 'A-B loop', 'Untertitel': 'Subtitles', 'Kinomodus': 'Theater mode',
    'Direkt mit YouTube interagieren (z. B. Werbung überspringen)': 'Interact with YouTube directly (e.g. skip ads)',
    'Direkt bedienen – z. B. „Werbung überspringen“ anklicken': 'Direct control – e.g. click “Skip ad”',
    'Playlist': 'Playlist', 'Verlauf leeren': 'Clear history', 'Als Nächstes': 'Up next', 'Zufällig': 'Shuffle', 'Wiederholen': 'Repeat',
    'Warteschlange leeren': 'Clear queue', 'In der Warteschlange suchen': 'Search the queue', 'Warteschlange durchsuchen': 'Search the queue',
    'Noch keine Videos': 'No videos yet',
    'Link oben einfügen oder im Browser „Zur Lumen-Warteschlange hinzufügen“ wählen. Reihenfolge per Ziehen ändern.': 'Paste a link above or choose “Add to Lumen queue” in the browser. Drag to reorder.',
    'Zuletzt gesehen': 'Recently watched', 'Noch nichts gesehen': 'Nothing watched yet', 'Hier erscheinen deine zuletzt abgespielten Videos.': 'Your recently played videos show up here.',
    'Bildanpassung': 'Picture adjustment', 'Zurücksetzen': 'Reset', 'Helligkeit': 'Brightness', 'Kontrast': 'Contrast',
    'Sättigung': 'Saturation', 'Farbton': 'Hue', 'Füllen (21:9)': 'Fill (21:9)', 'Drehen 90°': 'Rotate 90°', 'Spiegeln': 'Mirror',
    'Bühne': 'Stage', 'Ambiente-Licht – das Vorschaubild leuchtet um die Bühne': 'Ambient light – the thumbnail glows around the stage',
    'Nächstes Video automatisch abspielen': 'Autoplay next video', 'An der letzten Stelle weiterschauen': 'Resume where you left off',
    'Aktuelles Video': 'Current video', 'Noch nichts geladen': 'Nothing loaded yet', 'Link kopieren': 'Copy link', 'Gut zu wissen': 'Good to know',
    'Diese Lumen-Version spielt YouTube über den offiziellen Einbettungs-Player ab. Equalizer, Visualisierung und lokale Dateien gibt es weiterhin in deinem Desktop-Lumen-Player – YouTube gibt den Ton nicht zur Bearbeitung frei.':
      'This Lumen edition plays YouTube through the official embedded player. Equalizer, visualizer and local files remain in your desktop Lumen Player – YouTube doesn’t allow its audio to be processed.',
    'Manche Uploader erlauben das Einbetten nicht. Dann öffnet Lumen das Video auf Wunsch direkt auf YouTube.': 'Some uploaders don’t allow embedding. Lumen can then open the video directly on YouTube.',
    'Abspielen / Pause': 'Play / pause', 'Leertaste': 'Space', '5 s zurück / vor': 'Back / forward 5 s', '10 s zurück / vor': 'Back / forward 10 s',
    'Vorheriges / nächstes': 'Previous / next', 'Langsamer / schneller': 'Slower / faster', 'Normale Geschwindigkeit': 'Normal speed',
    'Springen zu 0–90 %': 'Jump to 0–90 %', 'Link einfügen': 'Paste link', 'Direkt bedienen': 'Direct control', 'Diese Hilfe': 'This help',
    'Titel': 'Title', 'Kanal': 'Channel', 'Video-ID': 'Video ID', 'Dauer': 'Duration', 'Tempo': 'Speed', 'Geladen': 'Loaded',
    'Livestream': 'Live stream', 'YouTube-Video': 'YouTube video', 'Zur Warteschlange hinzugefügt': 'Added to queue',
    'Ende der Warteschlange': 'End of queue', 'Playlist wird geladen …': 'Loading playlist …', 'Playlist konnte nicht geladen werden': 'Couldn’t load playlist',
    'B muss nach A liegen': 'B must come after A', 'A-B-Schleife aktiv': 'A-B loop on', 'Schleife aus': 'Loop off',
    'Untertitel an (wenn vorhanden)': 'Subtitles on (if available)', 'Untertitel aus': 'Subtitles off', 'Vollbild hier nicht erlaubt': 'Full screen not allowed here',
    'Direkt bedienen – Klicks gehen an YouTube': 'Direct control – clicks go to YouTube', 'Lumen-Steuerung aktiv': 'Lumen controls active',
    'Warteschlange geleert': 'Queue cleared', 'Zufallswiedergabe an': 'Shuffle on', 'Zufallswiedergabe aus': 'Shuffle off',
    'Wiederholen aus': 'Repeat off', 'Alle wiederholen': 'Repeat all', 'Video wiederholen': 'Repeat video',
    'Wiederholen: aus': 'Repeat: off', 'Wiederholen: alle': 'Repeat: all', 'Wiederholen: ein Video': 'Repeat: one video',
    'Link kopiert': 'Link copied', 'Kopieren nicht möglich': 'Couldn’t copy', 'Das ist kein YouTube-Link': 'That’s not a YouTube link',
    'YouTube nicht erreichbar': 'YouTube not reachable', 'Der YouTube-Player konnte nicht geladen werden. Bist du online?': 'The YouTube player couldn’t be loaded. Are you online?',
    'Die Video-ID ist ungültig.': 'The video ID is invalid.', 'Der Player konnte dieses Video nicht wiedergeben.': 'The player couldn’t play this video.',
    'Dieses Video wurde entfernt oder ist privat.': 'This video was removed or is private.',
    'Der Uploader erlaubt das Abspielen ausserhalb von YouTube nicht. Du kannst es direkt auf YouTube ansehen.': 'The uploader doesn’t allow playback outside YouTube. You can watch it directly on YouTube.',
    'Fill (21:9)': 'Fill (21:9)', 'läuft': 'playing',

    // ---------- Passwörter ----------
    'Passwörter': 'Passwords', 'Passwort': 'Password', 'Benutzername': 'Username', 'Nie': 'Never', 'Nicht jetzt': 'Not now',
    'Passwort speichern?': 'Save password?', 'Passwort aktualisieren?': 'Update password?', 'Übernehmen': 'Update', 'Verwalten': 'Manage',
    'Passwort gespeichert': 'Password saved', 'Passwort aktualisiert': 'Password updated',
    'Lumen speichert für diese Website keine Passwörter mehr': 'Lumen won’t offer to save passwords for this site',
    'Das Angebot ist abgelaufen – melde dich erneut an': 'This offer expired – sign in again',
    'Passwörter verwalten': 'Manage passwords', 'Passwörter durchsuchen': 'Search passwords', 'Nie gespeichert': 'Never saved',
    'Keine Websites.': 'No sites.', 'Noch keine gespeicherten Passwörter': 'No saved passwords yet',
    'Wenn du dich irgendwo anmeldest, fragt Lumen, ob es das Passwort speichern soll.': 'When you sign in somewhere, Lumen asks whether to save the password.',
    'Passwort kopieren': 'Copy password', 'Passwort kopiert': 'Password copied', 'Website öffnen': 'Open website',
    'Passwort löschen?': 'Delete password?', 'Passwort gelöscht': 'Password deleted',
    'Passwort konnte nicht entschlüsselt werden': 'Password couldn’t be decrypted',
    'Passwörter werden mit der Verschlüsselung deines Systems gespeichert und verlassen deinen Computer nie.': 'Passwords are stored with your system’s encryption and never leave your computer.',
    'Verschlüsselung nicht verfügbar – Passwörter können nicht gespeichert werden.': 'Encryption isn’t available – passwords can’t be saved.',
    'Speichern von Passwörtern anbieten': 'Offer to save passwords', 'Fragt nach jeder Anmeldung: Speichern, Nie oder Nicht jetzt': 'Asks after each sign-in: Save, Never or Not now',
    'Anmeldedaten automatisch vorschlagen': 'Suggest saved sign-ins',
    'Datei öffnen …': 'Open file …',
    'Alle schliessen': 'Close all', 'Alle Tabs geschlossen': 'All tabs closed', 'Im Hintergrund geöffnet': 'Opened in background',
    'Link in neuem Tab öffnen': 'Open link in new tab', 'Link im Hintergrund-Tab öffnen': 'Open link in background tab',
    'Im Lumen Player abspielen': 'Play in Lumen Player', 'Zur Lumen-Warteschlange hinzufügen': 'Add to Lumen queue',
    'Link-Adresse kopieren': 'Copy link address', 'Link teilen': 'Share link', 'Teilen': 'Share', 'Mehr': 'More', 'Leeren': 'Clear',
    'Bild in neuem Tab öffnen': 'Open image in new tab', 'Bild herunterladen': 'Download image', 'Desktop-Version': 'Desktop site',
    'Standardbrowser': 'Default browser', 'Links aus anderen Apps öffnen in Lumen': 'Links from other apps open in Lumen',
    'Als Standardbrowser festlegen': 'Set as default browser', 'Auf diesem Gerät nicht verfügbar.': 'Not available on this device.',
    'PDFs: Beim Öffnen einer PDF „Lumen Browser“ und „Immer“ wählen.': 'PDFs: when opening a PDF, choose “Lumen Browser” and “Always”.',
    'Im Menü auf den Stern tippen, um eine Seite zu speichern.': 'Tap the star in the menu to save a page.',
    'Dateien liegen im Ordner „Download“ deines Handys.': 'Files are saved in your phone’s “Download” folder.',
    'Fehlgeschlagen': 'Failed', 'Tabs · ': 'Tabs · ', 'Lokale Datei': 'Local file', 'In Lumen öffnen': 'Open in Lumen',
    'Standard-Apps': 'Default apps', 'Wird geprüft …': 'Checking …', 'Nur unter Windows verfügbar.': 'Only available on Windows.',
    'Standardbrowser für Links': 'Default browser for links', 'http- und https-Links aus anderen Programmen': 'http and https links from other programs',
    'PDF-Dateien': 'PDF files', 'Doppelklick auf eine .pdf-Datei': 'Double-clicking a .pdf file', 'Andere App': 'Other app',
    'Lumen als Standard festlegen': 'Make Lumen the default', 'Windows-Einstellungen': 'Windows settings', 'Erneut prüfen': 'Check again', 'Abmelden': 'Unregister',
    'Lumen wurde verschoben – bitte erneut festlegen.': 'Lumen was moved – please set it again.',
    'Windows erlaubt keiner App, sich selbst zum Standard zu machen. Lumen meldet sich an und öffnet die Windows-Einstellungen – dort wählst du „Lumen Browser“ als Webbrowser und für .pdf aus.': 'Windows doesn’t let apps make themselves the default. Lumen registers itself and opens Windows Settings – choose “Lumen Browser” as web browser and for .pdf there.',
    'Wähle jetzt in den Windows-Einstellungen „Lumen Browser“ aus': 'Now choose “Lumen Browser” in Windows Settings',
    'Lumen ist bei Windows abgemeldet': 'Lumen was unregistered from Windows', 'Beim Klick in ein Anmeldefeld zeigt Lumen deine gespeicherten Konten': 'When you click a sign-in field, Lumen shows your saved accounts'
  };

  const tr1 = (x) => { const r = trCore(x); return r == null ? x : r; };
  const num = (s) => s.replace(/(\d),(\d)/g, '$1.$2');
  const PAT = [
    [/^Suche jetzt mit (.+)$/, (a) => `Now searching with ${a}`],
    [/^Suche mit (.+) – klicken zum Wechseln$/, (a) => `Searching with ${a} – click to change`],
    [/^Mit (.+) suchen oder Adresse eingeben$/, (a) => `Search with ${a} or enter address`],
    [/^(.+) – Suche$/, (a) => `${a} search`],
    [/^(.+) – Lumen$/, (a) => `${tr1(a)} – Lumen`],
    [/^Aktualisiert (.+)$/, (a) => `Updated ${a}`],
    [/^(\d+) Quellen? nicht erreichbar$/, (n) => `${n} source${n === '1' ? '' : 's'} unreachable`],
    [/^Die Adresse von (.+) konnte nicht aufgelöst werden\. Ist sie richtig geschrieben\?$/, (a) => `The address of ${a === 'dieser Seite' ? 'this page' : a} couldn’t be found. Is it spelled correctly?`],
    [/^(.+) konnte nicht geladen werden\.$/, (a) => `${a === 'Die Seite' ? 'The page' : a} couldn’t be loaded.`],
    [/^(.+) hat die Verbindung abgelehnt\.$/, (a) => `${a} refused the connection.`],
    [/^(.+) hat zu lange nicht geantwortet\.$/, (a) => `${a} took too long to respond.`],
    [/^(\d+) Lesezeichen importiert$/, (n) => `${n} bookmark${n === '1' ? '' : 's'} imported`],
    [/^Lesezeichenleiste ausgeblendet \((.+)\)$/, (k) => `Bookmarks bar hidden (${fixKeys(k)})`],
    [/^Quelle hinzugefügt – (\d+) Meldungen gefunden$/, (n) => `Source added – ${n} stories found`],
    [/^Installation fehlgeschlagen: (.+)$/, (a) => `Installation failed: ${tr1(a)}`],
    [/^Laden fehlgeschlagen: (.+)$/, (a) => `Loading failed: ${tr1(a)}`],
    [/^Das ist kein lesbarer RSS\/Atom-Feed: (.+)$/, (a) => `That’s not a readable RSS/Atom feed: ${tr1(a)}`],
    [/^Download fehlgeschlagen \(HTTP (\d+)\)$/, (n) => `Download failed (HTTP ${n})`],
    [/^Download gestartet: (.+)$/, (a) => `Download started: ${a}`],
    [/^Download unterbrochen: (.+)$/, (a) => `Download interrupted: ${a}`],
    [/^Fertig: (.+)$/, (a) => `Done: ${a}`],
    [/^(Lädt|Pausiert|Fertig|Abgebrochen|Unterbrochen) · (.+)$/, (s, r) => `${tr1(s)} · ${r.replace(/ von /, ' of ')}`],
    [/^(\d+) (Video|Videos) auf dieser Seite herunterladen$/, (n) => `Download ${n} video${n === '1' ? '' : 's'} on this page`],
    [/^Download fehlgeschlagen: (.+)$/, (x) => `Download failed: ${x}`],
    [/^Download nicht möglich: (.+)$/, (x) => `Download not possible: ${x}`],
    [/^Ton als eigene Datei: (.+)$/, (x) => `Audio as separate file: ${x}`],
    [/^(\d+p|Stream) · MP4(.*)$/, (q, rest) => `${q} · MP4${rest.replace('Ton separat', 'separate audio')}`],
    [/^Werbeblocker: (\d+) blockiert$/, (n) => `Ad blocker: ${n} blocked`],
    [/^(\d+) blockiert auf dieser Seite$/, (n) => `${n} blocked on this page`],
    [/^Auf (.+) ausschalten$/, (h) => `Turn off on ${h}`],
    [/^Auf (.+) wieder einschalten$/, (h) => `Turn back on for ${h}`],
    [/^Aktiv · (\d+) blockiert seit dem Start$/, (n) => `On · ${n} blocked since start`],
    [/^Update fehlgeschlagen: (.+)$/, (e) => `Update failed: ${e}`],
    [/^(.+) wurde installiert$/, (a) => `${a === 'Erweiterung' ? 'Extension' : a} was installed`],
    [/^(.+) läuft im Hintergrund und hat kein Menü$/, (a) => `${a} runs in the background and has no menu`],
    [/^(Verlauf|Cache|Cookies & Websitedaten) löschen\?$/, (a) => `Delete ${tr1(a).toLowerCase()}?`],
    [/^(Verlauf|Cache|Cookies & Websitedaten) gelöscht$/, (a) => `${tr1(a)} deleted`],
    [/^(.+) entfernen\?$/, (a) => `Remove ${a === 'Erweiterung' ? 'extension' : a}?`],
    [/^(.+) hinzugefügt$/, (a) => `${a} added`],
    [/^(.+) geladen$/, (a) => `${a} loaded`],
    [/^Daten: (.+)$/, (a) => `Data: ${a}`],
    [/^Anmeldung bei Windows fehlgeschlagen: (.+)$/, (a) => `Registering with Windows failed: ${a}`],
    [/^· (.+)$/, (a) => `· ${tr1(a)}`],
    [/^(.+) · (Chrome Web Store|Entpackt)$/, (a, b) => `${a} · ${tr1(b)}`],
    [/^vor (\d+) Min\.$/, (n) => `${n} min ago`],
    [/^vor (\d+) Std\.$/, (n) => `${n} h ago`],
    [/^vor (\d+) Tagen$/, (n) => `${n} days ago`],
    // Player
    [/^(\d+) Videos aus der Playlist(?: \((\d+) neu\))?$/, (n, k) => `${n} videos from the playlist${k ? ` (${k} new)` : ''}`],
    [/^Fortgesetzt bei (.+)$/, (a) => `Resumed at ${a}`],
    [/^Punkt A bei (.+)$/, (a) => `Point A at ${a}`],
    [/^Lautstärke (\d+)%$/, (n) => `Volume ${n}%`],
    [/^Geschwindigkeit (.+)$/, (a) => `Speed ${num(a)}`],
    [/^(\d+),(\d+)×$/, (a, b) => `${a}.${b}×`],
    [/^Gedreht (\d+)°$/, (n) => `Rotated ${n}°`],
    [/^Unbekannter Fehler \((.+)\)\.$/, (a) => `Unknown error (${a}).`],
    [/^Tabs · (\d+)$/, (n) => `Tabs · ${n}`],
    [/^(\d+) Video(s?)( · .+)?$/, (n, s, r) => `${n} video${s}${r || ''}`],
    [/^(\d+) Videos$/, (n) => `${n} videos`],
    [/^Video ([\w-]{11})$/, (id) => `Video ${id}`]
  ];

  function fixKeys(s) { return s.replace(/\bStrg\b/g, 'Ctrl').replace(/\bPos1\b/g, 'Home').replace(/\bLeertaste\b/g, 'Space'); }

  let lang = 'de';

  function trCore(c) {
    if (!c) return null;
    if (Object.prototype.hasOwnProperty.call(EN, c)) return EN[c];
    for (const [re, f] of PAT) {
      const m = re.exec(c);
      if (m) return f(...m.slice(1));
    }
    const k = /^(.+?) \(([^()]+)\)$/.exec(c);
    if (k) {
      const a = trCore(k[1]);
      if (a != null || /\bStrg\b|\bPos1\b/.test(k[2])) return (a == null ? k[1] : a) + ' (' + fixKeys(k[2]) + ')';
    }
    if (/\bStrg\b|\bPos1\b/.test(c)) return fixKeys(c);
    return null;
  }

  function t(s) {
    if (lang !== 'en' || s == null) return s;
    s = String(s);
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    const r = trCore(m[2]);
    return r == null ? s : m[1] + r + m[3];
  }

  // ---------- DOM ----------
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  const ORIG = new WeakMap();
  const OATTR = new WeakMap();
  const skip = (el) => el && el.closest && el.closest('[data-noi18n],script,style');

  function doText(n) {
    const p = n.parentElement;
    if (!p || skip(p)) return;
    const cur = n.nodeValue;
    let rec = ORIG.get(n);
    if (!rec || (cur !== rec.o && cur !== rec.t)) rec = { o: cur, t: cur };
    rec.t = lang === 'en' ? t(rec.o) : rec.o;
    ORIG.set(n, rec);
    if (cur !== rec.t) n.nodeValue = rec.t;
  }
  function doEl(el) {
    if (skip(el)) return;
    let map = OATTR.get(el);
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      if (!map) { map = {}; OATTR.set(el, map); }
      const cur = el.getAttribute(a);
      let rec = map[a];
      if (!rec || (cur !== rec.o && cur !== rec.t)) rec = { o: cur, t: cur };
      rec.t = lang === 'en' ? t(rec.o) : rec.o;
      map[a] = rec;
      if (cur !== rec.t) el.setAttribute(a, rec.t);
    }
  }
  function walk(node) {
    if (node.nodeType === 3) { doText(node); return; }
    if (node.nodeType !== 1) return;
    doEl(node);
    const w = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doEl(n); }
  }

  let observer = null;
  function observe() {
    if (observer) return;
    observer = new MutationObserver((muts) => {
      if (lang !== 'en') return;
      for (const m of muts) {
        if (m.type === 'childList') m.addedNodes.forEach(walk);
        else if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doEl(m.target);
      }
    });
    observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  function setLang(l) {
    l = l === 'en' ? 'en' : 'de';
    const changed = l !== lang;
    lang = l;
    document.documentElement.lang = l;
    if (changed || l === 'en') walk(document.documentElement);
    observe();
  }

  root.LumenI18n = {
    setLang, t,
    get lang() { return lang; },
    locale: () => (lang === 'en' ? 'en-GB' : 'de-CH')
  };
})(typeof self !== 'undefined' ? self : this);
