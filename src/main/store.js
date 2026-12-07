'use strict';
// Einfacher JSON-Speicher im Benutzerordner (lumen-data.json)
const fs = require('fs');
const path = require('path');

const data = {
  settings: null,
  bookmarks: [],
  history: [],
  session: null,
  window: null,
  permissions: {},
  extensions: {}
};

let file = null;
let timer = null;

function init(dir) {
  file = path.join(dir, 'lumen-data.json');
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw && typeof raw === 'object') Object.assign(data, raw);
  } catch (_) { /* erster Start */ }
  if (!Array.isArray(data.bookmarks)) data.bookmarks = [];
  if (!Array.isArray(data.history)) data.history = [];
  if (!data.permissions || typeof data.permissions !== 'object') data.permissions = {};
  if (!data.extensions || typeof data.extensions !== 'object') data.extensions = {};
}

function save() {
  clearTimeout(timer);
  timer = setTimeout(flush, 400);
}

function flush() {
  clearTimeout(timer);
  if (!file) return;
  try {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  } catch (e) {
    console.error('[store] Speichern fehlgeschlagen:', e);
  }
}

module.exports = { data, init, save, flush };
