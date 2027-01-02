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

// ===== إشعارات فورية (Web Push) =====
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (error) {
    data = { title: 'Sro Market', body: event.data ? event.data.text() : '' };
  }
  const title = data.title && String(data.title).trim() ? data.title : 'Sro Market';
  const body = data.body && String(data.body).trim() && data.body !== 'null' ? data.body : 'افتح التطبيق تشوف الجديد.';
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || 'sromarket',
    data: { url: data.url || '/' },
    dir: 'rtl',
    lang: 'ar',
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const all = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if ('focus' in client) {
        try { await client.focus(); } catch (error) {}
        if ('navigate' in client) { try { await client.navigate(target); } catch (error) {} }
        return;
      }
    }
    if (clients.openWindow) await clients.openWindow(target);
  })());
});
