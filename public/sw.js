'use strict';
// Service worker بسيط: بيخلي التطبيق يفتح كتطبيق على الموبايل، وبيخلي الملفات الأساسية تشتغل من الكاش لو النت وقع.
// الاستراتيجية: الشبكة الأول دايمًا، والكاش بديل بس. الـ API والدخول مش بيتلمسوا خالص.
const CACHE = 'sro-v1';
const ASSETS = ['/styles.css', '/app.js', '/i18n.js', '/logo.svg', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(ASSETS.map((path) => cache.add(path).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/') || url.pathname.startsWith('/uploads/')) return;
  event.respondWith((async () => {
    try {
      const fresh = await fetch(request);
      const cacheable = url.pathname === '/' || ASSETS.includes(url.pathname);
      if (fresh && fresh.ok && cacheable) {
        const copy = fresh.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
      }
      return fresh;
    } catch (error) {
      const cached = await caches.match(request);
      if (cached) return cached;
      throw error;
    }
  })());
});
