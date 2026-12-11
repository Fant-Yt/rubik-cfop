const CACHE_NAME = 'rubik-cfop-ai-v8';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './cube3d.js',
  './rubik_solver.js',
  './manifest.json',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './ort/ort.wasm.min.js',
  './ort/ort-wasm-simd-threaded.mjs',
  './ort/ort-wasm-simd-threaded.wasm',
  './models/cross.onnx',
  './models/f2l_0.onnx',
  './models/f2l_1.onnx',
  './models/f2l_2.onnx',
  './models/f2l_3.onnx',
  './models/oll.onnx',
  './models/pll.onnx'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  e.respondWith(
    caches.match(e.request).then((cached) => cached || fetch(e.request))
  );
});
