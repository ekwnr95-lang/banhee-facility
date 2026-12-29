const CACHE_NAME = 'facility-pwa-v1.9.4';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest?v=1.9.4',
  './css/styles.css?v=1.9.4',
  './js/constants.js',
  './js/statutory-tips.js',
  './js/inventory-templates.js',
  './js/checklist-templates.js',
  './js/spec-editor.js',
  './js/equipment-bulk.js',
  './js/table-ux.js',
  './js/pdf-renderer.js',
  './js/cad-parser.js',
  './js/cad-export.js',
  './js/drawing-batch.js',
  './js/building-drawing.js',
  './js/utils.js',
  './js/storage.js',
  './js/drive-sync.js',
  './js/gemini-ocr.js',
  './js/qr.js',
  './js/reports.js',
  './js/app.js',
  './icons/icon-192.png?v=1.1.0',
  './icons/icon-512.png?v=1.1.0',
  './icons/apple-touch-icon.png?v=1.1.0',
  './icons/favicon-64.png?v=1.1.0'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 외부 API (Google Drive, GIS, Gemini API 등)는 캐시하지 않고 네트워크 직접 호출
  if (url.origin !== self.location.origin) return;

  // 모든 동일 출처 앱 리소스를 Network-First로 통일해 HTML/JS/CSS 버전 불일치 방지
  // 오프라인(지하 기계실 등)일 때만 캐시에서 즉시 응답
  event.respondWith(
    fetch(req)
      .then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then(cached => cached || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});
