// Service worker minimal: syarat instalasi PWA di Chrome. Tidak menyimpan cache
// agar API & halaman selalu terbaru.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
