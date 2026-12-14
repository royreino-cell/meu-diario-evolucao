'use strict';
/* Service worker: cache-first dos arquivos do app (offline após a 1ª visita).
   Não guarda nem envia dados pessoais — registros vivem no IndexedDB,
   que não é afetado por atualização do app. */
var CACHE = 'meu-diario-evolucao-v1';
var ARQUIVOS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(ARQUIVOS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (chaves) {
      return Promise.all(chaves.map(function (chave) {
        return chave === CACHE ? null : caches.delete(chave);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then(function (emCache) {
      if (emCache) return emCache;
      return fetch(event.request).then(function (resposta) {
        /* Só arquivos do próprio app entram no cache. */
        var url = new URL(event.request.url);
        if (resposta.ok && url.origin === self.location.origin) {
          var copia = resposta.clone();
          caches.open(CACHE).then(function (cache) { cache.put(event.request, copia); });
        }
        return resposta;
      }).catch(function () {
        if (event.request.mode === 'navigate') return caches.match('./index.html');
        throw new Error('Offline e arquivo não está no cache.');
      });
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientes) {
      for (var i = 0; i < clientes.length; i++) {
        if ('focus' in clientes[i]) return clientes[i].focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./index.html');
      return null;
    })
  );
});
