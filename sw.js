// PeraPera Service Worker — atomic versioned shell + content-hashed audio cache with Range (206) support.

// BEGIN GENERATED (tools/stamp_sw.py — do not edit)
const VERSION = '63f0bcbd54';
const SHELL = [
  "./",
  "./audio/manifest.json",
  "./audio/sizes.json",
  "./data/index.js",
  "./data/patterns.json",
  "./data/speak-scenes.json",
  "./data/vibes-scenes.json",
  "./data/vocab-links.json",
  "./data/vocab-overrides.json",
  "./data/vocab.json",
  "./fonts/plus-jakarta-sans-latin.woff2",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/icon.svg",
  "./index.html",
  "./manifest.json",
  "./src/actions.js",
  "./src/audio.js",
  "./src/backup.js",
  "./src/jp.js",
  "./src/main.js",
  "./src/mic.js",
  "./src/platform.js",
  "./src/router.js",
  "./src/state.js",
  "./src/ui.js",
  "./src/views/components.js",
  "./src/views/home.js",
  "./src/views/pitch-view.js",
  "./src/views/scenes.js",
  "./src/views/speak.js",
  "./src/views/vault.js",
  "./src/views/vibes.js",
  "./src/vocab.js",
  "./style.css"
];
// END GENERATED

const SHELL_CACHE = `perapera-shell-${VERSION}`;
const AUDIO_CACHE = 'perapera-audio';

function scopeUrl(rel) {
  const base = (self.registration && self.registration.scope) || self.location.href;
  return new URL(rel, base).href;
}

const SHELL_URLS = new Set(SHELL.map(scopeUrl));

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async cache => {
      await Promise.all(
        SHELL.map(async rel => {
          const req = new Request(scopeUrl(rel), { cache: 'reload' });
          const res = await fetch(req);
          if (!res.ok) throw new Error(`Precache failed for ${rel}: ${res.status}`);
          await cache.put(scopeUrl(rel), res);
        })
      );
    })
  );
  // Do NOT call skipWaiting() automatically — wait for user's Reload click via message.
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      // 1. Delete old versioned shell caches
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(k => k.startsWith('perapera-shell-') && k !== SHELL_CACHE)
          .map(k => caches.delete(k))
      );

      // 2. Prune audio cache entries no longer referenced by the new audio/manifest.json
      try {
        const shellCache = await caches.open(SHELL_CACHE);
        const manifestRes =
          (await shellCache.match(scopeUrl('./audio/manifest.json'))) ||
          (await fetch(scopeUrl('./audio/manifest.json'), { cache: 'reload' }));
        if (manifestRes && manifestRes.ok) {
          const manifest = await manifestRes.json();
          const validUrls = new Set(Object.values(manifest).map(rel => scopeUrl(rel)));
          const audioCache = await caches.open(AUDIO_CACHE);
          const cachedReqs = await audioCache.keys();
          await Promise.all(
            cachedReqs
              .filter(req => !validUrls.has(req.url))
              .map(req => audioCache.delete(req))
          );
        }
      } catch {
        // Ignore pruning errors when offline
      }

      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function respondWithRange(cachedRes, rangeHeader) {
  const blob = await cachedRes.blob();
  const total = blob.size;

  const match = /^bytes=(\d*)-(\d*)$/i.exec((rangeHeader || '').trim());
  if (!match) {
    return new Response(blob, {
      status: 200,
      headers: {
        'Content-Type': cachedRes.headers.get('Content-Type') || 'audio/mpeg',
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes'
      }
    });
  }

  let start;
  let end;
  if (match[1] === '' && match[2] !== '') {
    // Suffix range: bytes=-N
    const suffix = Math.min(total, Number(match[2]));
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(match[1]) || 0;
    end = match[2] !== '' ? Math.min(total - 1, Number(match[2])) : total - 1;
  }

  if (start >= total || start > end) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` }
    });
  }

  const chunk = blob.slice(start, end + 1);
  return new Response(chunk, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': cachedRes.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(chunk.size),
      'Accept-Ranges': 'bytes'
    }
  });
}

async function handleAudioFetch(req) {
  const cleanUrl = req.url.split('#')[0];
  const audioCache = await caches.open(AUDIO_CACHE);
  let cached = await audioCache.match(cleanUrl);

  if (!cached) {
    // Fetch full file without Range header so cache.put never sees 206 Partial Content
    let netRes;
    try {
      netRes = await fetch(new Request(cleanUrl, { mode: 'same-origin' }));
    } catch {
      return Response.error();
    }
    if (netRes.status === 200) {
      await audioCache.put(cleanUrl, netRes.clone());
      cached = netRes;
    } else {
      return netRes;
    }
  }

  const rangeHeader = req.headers.get('Range');
  if (rangeHeader) {
    return respondWithRange(cached, rangeHeader);
  }

  const blob = await cached.blob();
  return new Response(blob, {
    status: 200,
    headers: {
      'Content-Type': cached.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Length': String(blob.size),
      'Accept-Ranges': 'bytes'
    }
  });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Let cross-origin requests (e.g. Google Fonts Zen Kaku Gothic New) go straight to network.
  if (url.origin !== self.location.origin) return;

  // 1. Page navigations -> serve ./index.html from versioned shell cache
  if (req.mode === 'navigate') {
    event.respondWith(
      caches
        .open(SHELL_CACHE)
        .then(cache => cache.match(scopeUrl('./index.html')))
        .then(hit => hit || fetch(req))
    );
    return;
  }

  // 2. Versioned app shell assets (exact match from current SHELL_CACHE so modules never mix)
  const cleanHref = `${url.origin}${url.pathname}`;
  if (SHELL_URLS.has(cleanHref)) {
    event.respondWith(
      caches
        .open(SHELL_CACHE)
        .then(cache => cache.match(cleanHref))
        .then(hit => hit || fetch(req))
    );
    return;
  }

  // 3. Content-hashed audio clips with Range (206) support
  if (url.pathname.includes('/audio/') && url.pathname.endsWith('.mp3')) {
    event.respondWith(handleAudioFetch(req));
    return;
  }

  // 4. Everything else -> network
});
