/* Service Worker：预缓存全部文件，让 iPad 加到主屏后离线秒开。
   更新 App 后请把下面的版本号 +1，用户下次打开即自动更新。 */
const CACHE = 'eb-v26';

const ASSETS = [
  './',
  './index.html',
  './style.css',
  './data.js',
  './data3500.js',
  './manifest.webmanifest',
  './js/store.js',
  './js/scheduler.js',
  './js/parser.js',
  './js/app.js',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  // OCR 引擎（SW 预缓存确保离线也能用）
  './lib/tesseract/tesseract.min.js',
  './lib/tesseract/worker.min.js',
  './lib/tesseract/tesseract-core-lstm.wasm.js',
  './lib/tesseract/tesseract-core-simd-lstm.wasm.js',
  './lib/tesseract/eng.traineddata.gz',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* 缓存优先 + 后台更新：本地命中立即返回（快），同时静默拉取新版（保持最新）。 */
const AUDIO_CACHE = 'eb-audio-v1';
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 有道词典 TTS 音频：缓存优先，听过一次就离线可用
  if (url.hostname === 'dict.youdao.com') {
    e.respondWith(
      caches.open(AUDIO_CACHE).then((c) => c.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone());
          return res;
        }).catch(() => hit);
      }))
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req)
        .then((res) => {
          if (res && res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() => hit);   // 网络失败就返回缓存里的东西，别把 HTML 塞给 JS 请求
      return hit || net;
    })
  );
});

