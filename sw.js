/* ══════════════════════════════════════════════════════════════
   HexaVision · Service Worker  v2.0
   전략: 정적 자원 → Cache First / API → Network Only
   ══════════════════════════════════════════════════════════════ */

const CACHE_NAME = 'hexavision-v2';

/* 오프라인에서도 열 수 있도록 미리 캐시할 정적 파일 목록 */
const STATIC_ASSETS = [
  '/06010000/',
  '/06010000/index.html',
  '/06010000/manifest.json',
  '/06010000/icon-192.png',
  '/06010000/icon-512.png',
  '/06010000/logo-mark.svg',
  '/06010000/logo-mark.png',
];

/* 외부 CDN (Pretendard, Font Awesome, Google Fonts) */
const CDN_ORIGINS = [
  'cdn.jsdelivr.net',
  'cdnjs.cloudflare.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
];

/* ── Install: 정적 파일 사전 캐시 ── */
self.addEventListener('install', event => {
  console.log('[HexaVision SW] Install');
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(STATIC_ASSETS).catch(err => {
        console.warn('[SW] 일부 자원 캐시 실패 (무시):', err);
      });
    })
  );
  self.skipWaiting();
});

/* ── Activate: 이전 버전 캐시 정리 ── */
self.addEventListener('activate', event => {
  console.log('[HexaVision SW] Activate');
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k !== CACHE_NAME)
          .map(k => {
            console.log('[SW] 구 캐시 삭제:', k);
            return caches.delete(k);
          })
      )
    )
  );
  self.clients.claim();
});

/* ── Fetch: 요청 유형별 전략 분기 ── */
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  /* 1. 백엔드 API 요청 (Tailscale) → 항상 네트워크, 캐시 금지 */
  if (url.hostname.includes('ts.net') || url.hostname.includes('tailscale')) {
    event.respondWith(
      fetch(request).catch(() =>
        new Response(JSON.stringify({ error: 'offline' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        })
      )
    );
    return;
  }

  /* 2. CDN 폰트/아이콘 → Stale-While-Revalidate */
  if (CDN_ORIGINS.some(o => url.hostname.includes(o))) {
    event.respondWith(
      caches.open(CACHE_NAME).then(cache =>
        cache.match(request).then(cached => {
          const fetchPromise = fetch(request).then(response => {
            if (response.ok) cache.put(request, response.clone());
            return response;
          });
          return cached || fetchPromise;
        })
      )
    );
    return;
  }

  /* 3. 같은 오리진(GitHub Pages) 정적 자원 → Cache First → Network */
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then(cached => {
        if (cached) return cached;

        return fetch(request).then(response => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(request, clone));
          }
          return response;
        }).catch(() =>
          /* 오프라인 상태에서 HTML 요청이면 index.html 반환 */
          request.headers.get('accept')?.includes('text/html')
            ? caches.match('/06010000/index.html')
            : new Response('Offline', { status: 503 })
        );
      })
    );
    return;
  }

  /* 4. 그 외 → 기본 fetch */
  event.respondWith(fetch(request));
});
