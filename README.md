# Lumen Browser

> 🇬🇧 **English:** Lumen is available in German and English. Switch via the ⋮ menu → *English*, or Settings → *Sprache / Language*. Build on Windows with `build.bat` (needs Node.js LTS).

Dein eigener Desktop-Browser im Lumen-Design mit Startseite, Tabs, Lesezeichen, Chrome-Erweiterungen, eigenen News und dem **Lumen Player für YouTube**.

## Schnellstart (Windows)

1. **Node.js LTS** installieren: <https://nodejs.org>
2. Ordner entpacken und **`build.bat`** doppelklicken.
   - `npm install` installiert alles,
   - `npm audit fix --force` behebt gemeldete Sicherheitslücken,
   - danach entsteht die App im Ordner `dist`:
     - `LumenBrowser-Setup-1.0.0.exe`: Installer mit Desktop-Verknüpfung
     - `LumenBrowser-Portable-1.0.0.exe`: läuft ohne Installation
3. Nur ausprobieren, ohne zu bauen: **`start.bat`**.

> `npm audit fix --force` darf Pakete auf neue Hauptversionen heben. Scheitert der Build danach, stellt `build.bat` die vorherigen Versionen automatisch wieder her und baut erneut.

## Website

Im Ordner `website/` liegt eine Vorstellungsseite für Lumen (Deutsch/Englisch). Mit der `netlify.toml` lässt sie sich direkt auf Netlify veröffentlichen: In Netlify „Add new site“ → „Import an existing project“ → dieses Repo wählen – alle Einstellungen kommen aus der Datei. Netlify veröffentlicht nur `website/` und baut den Browser nicht.

## Was drin ist

| Bereich | Funktionen |
|---|---|
| **Suche** | Google, Bing, DuckDuckGo, Brave, Ecosia, Startpage, Qwant, YouTube, Wikipedia oder eine eigene Such-URL. Wechsel per Klick auf der Startseite oder im Adressfeld. Suchvorschläge. Kürzel wie `yt lofi` oder `w Zürich`. |
| **Tabs** | Ziehen zum Sortieren, Mittelklick schliesst, Rechtsklick-Menü, Stummschalten, geschlossene Tabs wiederherstellen, Sitzung beim Start wiederherstellen |
| **Lesezeichen** | Stern im Adressfeld / Strg+D, Lesezeichenleiste, Schnellzugriff auf der Startseite, Verwaltung, Import/Export (HTML aus Chrome, Edge oder Firefox) |
| **News** | RSS/Atom-Quellen frei wählbar, Kategorien, Karten- oder Listenansicht, Vorschläge zum Hinzufügen (SRF, NZZ, 20 Minuten, tagesschau, heise …) |
| **Erweiterungen** | Chrome Web Store wie in Chrome („Hinzufügen“ direkt auf der Store-Seite), automatische Updates, Toolbar-Knöpfe mit Popups und Badges, Kontextmenü-Einträge, `chrome.tabs`/`windows`/`cookies`/`contextMenus`/`scripting`/`downloads`, Native Messaging (z. B. CoApp von Video DownloadHelper), entpackte Erweiterungen, ein-/ausschalten |
| **Video-Downloader** | Eingebaut: Knopf in der Werkzeugleiste zeigt die Videos der Seite – Videodateien und HLS-Streams in allen Qualitäten (auch AES-128-verschlüsselt), gespeichert als MP4. Nicht möglich: DRM-geschützte Dienste, Livestreams, YouTube |
| **Werbeblocker** | Eingebaut (Ghostery-Engine mit uBlock-/EasyList-Filtern): blockiert Werbung und Tracker, blendet Werbeflächen aus, pro Website abschaltbar, Zähler im Schild-Symbol |
| **Lumen Player** | YouTube-Videos, Shorts und Playlists auf der Lumen-Bühne: Playlist, Verlauf, Weiterschauen, A-B-Schleife, Tempo, Untertitel, Bildregler, Kinomodus, Ambiente-Licht, Vollbild |
| **Dateien & PDFs** | Eingebauter PDF-Viewer. PDFs, Bilder, Videos, Musik, Text und HTML öffnen über Menü ⋮ → *Datei öffnen* (Strg+O), per Drag & Drop, durch Einfügen eines Pfads wie `C:\Users\…\Datei.pdf` in die Adresszeile oder direkt aus den Downloads. |
| **Standard-App** | Lumen meldet sich bei Windows als Browser und PDF-Viewer an (Installer oder Einstellungen → *Standard-Apps*). In den Windows-Einstellungen wählst du Lumen dann für Links und .pdf aus. |
| **Passwörter** | Nach jeder Anmeldung fragt Lumen „Speichern“, „Nie“ oder „Nicht jetzt“ (wie Chrome). Beim Klick in ein Anmeldefeld schlägt Lumen gespeicherte Konten vor. Verwaltung unter Menü ⋮ → *Passwörter*: anzeigen, kopieren, löschen, „Nie gespeichert“-Liste. Verschlüsselt mit Windows (DPAPI), bleibt auf deinem Computer. |
| **Sprache** | Deutsch und Englisch, umschaltbar im Menü ⋮ oder unter Einstellungen → *Sprache / Language* (gilt auch für den Lumen Player und die Rechtsklick-Menüs) |
| **Design** | Dunkel/Hell/System, 7 Akzentfarben + eigene Farbe, Startseiten-Hintergründe (Lumen-Glow, Aurora, Schlicht, eigenes Bild) |
| **Vollbild** | F11 für den Browser (Leiste erscheint, wenn die Maus an den oberen Rand geht), Videos im Vollbild aus jeder Seite und im Lumen Player |
| **Sonstiges** | Verlauf, Downloads, Suchen auf der Seite, Zoom, Entwicklertools, Rechtschreibprüfung, Berechtigungsabfragen, „Im Standardbrowser öffnen“ |

## Android-App (APK)

**Variante A – auf deinem PC:** `build-apk.bat` doppelklicken. Beim ersten Mal werden Java, die Android-Werkzeuge und Gradle automatisch geladen (ca. 1 GB), danach geht es schnell. Die App liegt dann in `dist-android\Lumen-Browser.apk`.

**Variante B – ohne Installation, auf GitHub:** Bei jeder Änderung an der Android-App baut GitHub die APK automatisch (Actions → *Android-Build* → Artefakt *Lumen-Browser-Android*). Manuell: Actions → Android-Build → *Run workflow*. Mit einem Tag wie `v1.0.0` landet die APK zusätzlich im Release.

Aufs Handy: APK hinüberschicken, antippen, „Installieren“ (beim ersten Mal die Installation aus dieser Quelle erlauben). Danach in Lumen: Menü ⋮ → Einstellungen → **Als Standardbrowser festlegen**.

Auf Android gibt es Tabs, Startseite mit News und Suchmaschinen-Auswahl, Lesezeichen, Verlauf, Downloads, PDF-Viewer, den Lumen Player für YouTube, Auf Seite suchen, Desktop-Version und Deutsch/English. Chrome-Erweiterungen und der Passwort-Manager sind nur in der Windows-Version – auf Android übernimmt der Autofill-Dienst des Handys (z. B. Google Passwortmanager) das Ausfüllen.

## YouTube im Lumen Player öffnen

- Auf einer YouTube-Seite oben im Adressfeld auf **„In Lumen abspielen“** klicken.
- Rechtsklick auf einen YouTube-Link → **„Im Lumen Player abspielen“** oder **„Zur Lumen-Warteschlange hinzufügen“**.
- Im Player oben einen Link, eine Playlist oder eine Video-ID einfügen.
- Einstellungen → *YouTube & Lumen Player* → YouTube-Links automatisch im Lumen Player öffnen.

Dein Desktop-Lumen-Player bleibt unverändert. Diese YouTube-Version liegt nur hier unter `src/player/`.

## Grenzen, die du kennen solltest

- **Erweiterungen:** Lumen ergänzt die Chrome-Schnittstellen, die Electron fehlen ([electron-chrome-extensions](https://github.com/samuelmaddock/electron-browser-shell)), und holt `runtime.onInstalled`/`onStartup` nach. Nicht verfügbar sind `declarativeNetRequest` (darum laufen Werbeblocker-Erweiterungen wie uBlock Origin Lite nicht – dafür gibt es den eingebauten Werbeblocker), `chrome.bookmarks`, `chrome.history` und Google-Konto-Funktionen (`identity`, Chrome-Sync).
- **Selbsttest:** `.github/workflows/desktop-selftest.yml` startet Lumen auf GitHub unsichtbar und prüft Erweiterungen (Toolbar-Knopf, Popup, Content-Scripts, Chrome-Schnittstellen, Web-Store-Installation, Neustart) und den Werbeblocker.
- **Google-Anmeldung:** Google blockiert Anmeldungen in eingebetteten Browsern manchmal („Browser nicht sicher“). Lumen tritt wie Chrome auf, das hilft meistens, aber nicht immer.
- **Lumen Player:** YouTube läuft über den offiziellen Einbettungs-Player. Manche Videos erlauben das Einbetten nicht. Dann bietet Lumen „Auf YouTube öffnen“ an. Werbung kann vorkommen; mit dem Hand-Knopf (D) klickst du direkt in den YouTube-Player, z. B. auf „Überspringen“.
- **Equalizer & Visualisierung** gibt es nur im Desktop-Lumen-Player, weil YouTube den Ton nicht zur Bearbeitung freigibt.

## Projektstruktur

```
build.bat / start.bat     Bauen bzw. direkt starten
src/main/                 Electron-Hauptprozess (Fenster, Erweiterungen, Passwörter, Speicher, Tastenkürzel)
src/ui/                   Browser-Oberfläche (Tabs, Startseite, News, Einstellungen)
src/player/               Lumen Player – YouTube-Webversion
src/shared/yt.js          YouTube-Link-Erkennung
src/shared/i18n.js        Sprachumschaltung Deutsch / English
src/android-ui/           Oberfläche der Android-App
android/                  Android-Projekt (Kotlin), build-apk.bat baut daraus die APK
build/                    App-Icon und Installer-Skript
website/                  Vorstellungsseite (Netlify, siehe netlify.toml)
```

Daten (Lesezeichen, Verlauf, Einstellungen, Erweiterungen) liegen in `%APPDATA%\Lumen Browser`.
