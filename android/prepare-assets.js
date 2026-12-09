#!/usr/bin/env node
/* Kopiert Oberfläche, Lumen Player und gemeinsame Skripte ins Android-Projekt.
 *   assets/ui/      Android-Oberfläche (src/android-ui) + Suchmaschinen und News (src/ui)
 *   assets/player/  Lumen Player für YouTube (src/player)
 *   assets/shared/  Sprachen und YouTube-Erkennung (src/shared)
 * Aufruf (aus dem Repo-Hauptordner):  node android/prepare-assets.js */
'use strict';
const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '..');
const out = path.join(__dirname, 'app', 'src', 'main', 'assets');

function copyDir(from, to, filter) {
  fs.mkdirSync(to, { recursive: true });
  let n = 0;
  for (const name of fs.readdirSync(from)) {
    const src = path.join(from, name);
    if (fs.statSync(src).isDirectory()) { n += copyDir(src, path.join(to, name), filter); continue; }
    if (filter && !filter(name)) continue;
    fs.copyFileSync(src, path.join(to, name));
    n++;
  }
  return n;
}

fs.rmSync(out, { recursive: true, force: true });
let n = 0;
n += copyDir(path.join(repo, 'src', 'android-ui'), path.join(out, 'ui'));
for (const f of ['engines.js', 'news.js']) {
  fs.copyFileSync(path.join(repo, 'src', 'ui', f), path.join(out, 'ui', f));
  n++;
}
n += copyDir(path.join(repo, 'src', 'player'), path.join(out, 'player'));
n += copyDir(path.join(repo, 'src', 'shared'), path.join(out, 'shared'));

for (const must of ['ui/index.html', 'ui/mobile.js', 'ui/pdf.html', 'player/index.html', 'shared/i18n.js', 'shared/yt.js']) {
  if (!fs.existsSync(path.join(out, must))) throw new Error('Fehlt im Android-Projekt: ' + must);
}
console.log(`Oberfläche übernommen: ${n} Dateien nach android/app/src/main/assets`);
