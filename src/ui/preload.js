'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const inv = (ch, ...a) => ipcRenderer.invoke(ch, ...a);

// <browser-action-list>: Toolbar-Knöpfe der Erweiterungen (Popups, Badges, Rechtsklick-Menü)
try { require('electron-chrome-extensions/browser-action').injectBrowserAction(); } catch (e) { console.error('[ext] browser-action', e); }
const EVENTS = new Set(['shortcut', 'tab:open', 'lumen:play', 'lumen:queue', 'search', 'download', 'win:fullscreen', 'pw:offer',
  'ext:changed', 'media:changed', 'ext:create-tab', 'ext:select-tab', 'ext:remove-tab', 'adblock:count', 'adblock:changed']);

contextBridge.exposeInMainWorld('lumen', {
  media: {
    list: (wcId) => inv('media:list', wcId),
    download: (wcId, itemId, variant) => inv('media:download', wcId, itemId, variant)
  },
  dlCancel: (id) => inv('dl:cancel', id),
  preconnect: (origin) => ipcRenderer.send('net:preconnect', origin),
  platform: process.platform,
  getState: () => inv('store:get'),
  set: (key, value) => inv('store:set', key, value),
  history: {
    get: () => inv('history:get'),
    add: (e) => inv('history:add', e),
    remove: (time) => inv('history:remove', time),
    clear: () => inv('history:clear')
  },
  fetchText: (url) => inv('net:text', url),
  suggest: (q, engine) => inv('suggest', q, engine),
  ext: {
    list: () => inv('ext:list'),
    install: (input) => inv('ext:install', input),
    unpacked: () => inv('ext:unpacked'),
    toggle: (key, on) => inv('ext:toggle', key, on),
    remove: (key) => inv('ext:remove', key),
    update: () => inv('ext:update'),
    ready: () => inv('ext:ready'),
    select: (wcId) => ipcRenderer.send('ext:select', wcId),
    tabReady: (req, wcId) => ipcRenderer.send('ext:tab-ready', req, wcId)
  },
  adblock: {
    state: (url) => inv('adblock:state', url),
    count: (wcId) => inv('adblock:count', wcId),
    enable: (on) => inv('adblock:enable', on),
    allow: (host, allow) => inv('adblock:allow', host, allow)
  },
  win: {
    isFullscreen: () => inv('win:isFullscreen'),
    toggleFullscreen: () => inv('win:toggleFullscreen'),
    setOverlay: (o) => inv('win:overlay', o)
  },
  openExternal: (url) => inv('shell:openExternal', url),
  showItem: (p) => inv('shell:showItem', p),
  clearData: (what) => inv('data:clear', what),
  openFile: () => inv('file:open'),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch (_) { return ''; } },
  defaults: {
    status: () => inv('defaults:status'),
    register: () => inv('defaults:register'),
    unregister: () => inv('defaults:unregister'),
    settings: () => inv('defaults:settings')
  },
  pw: {
    decide: (d) => inv('pw:decide', d),
    list: () => inv('pw:list'),
    reveal: (id) => inv('pw:reveal', id),
    copy: (id) => inv('pw:copy', id),
    remove: (id) => inv('pw:remove', id),
    unnever: (origin) => inv('pw:unnever', origin)
  },
  info: () => inv('app:info'),
  on: (ch, fn) => {
    if (!EVENTS.has(ch)) return;
    ipcRenderer.on(ch, (_e, d) => fn(d));
  }
});
