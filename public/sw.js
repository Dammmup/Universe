/**
 * Работа без сети.
 *
 * Страница — сначала из сети (чтобы новый деплой приходил сразу), при обрыве —
 * из кэша. Всё неизменяемое — чанки с хэшем в имени, текстуры, модели тела, шрифт,
 * иконки — из кэша, а сеть дополняет его при первом запросе. Пройдя путь один
 * раз онлайн, его можно пройти снова без интернета.
 *
 * Аудио не кэшируется: браузер запрашивает его кусками (Range), и кэш целого
 * файла отдавал бы неверные ответы. Без сети нейрон просто звучит процедурно.
 */
const VERSION = 'reality-v3';
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png'];
const IMMUTABLE = /^\/(assets|textures|models|icons)\/|\/Roboto-Regular\.ttf$/;

self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
            .then(() => self.clients.claim()),
    );
});

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET' || request.headers.has('range')) return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    // Страницу ошибки в кэш не кладём: без сети она заменила бы сайт
                    if (response.ok) {
                        const copy = response.clone();
                        caches.open(VERSION).then((cache) => cache.put('/', copy));
                    }
                    return response;
                })
                .catch(() => caches.match('/')),
        );
        return;
    }

    if (IMMUTABLE.test(url.pathname)) {
        event.respondWith(
            caches.match(request).then((hit) => hit || fetch(request).then((response) => {
                if (response.ok) {
                    const copy = response.clone();
                    caches.open(VERSION).then((cache) => cache.put(request, copy));
                }
                return response;
            })),
        );
    }
});
