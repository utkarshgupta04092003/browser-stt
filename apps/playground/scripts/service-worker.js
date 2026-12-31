const { caches, location, Request, Response, URL } = globalThis;

const PREFIX = "playground-";
const CACHE_NAME = `${PREFIX}__VERSION__`;
const FILES = "__FILES__";

async function install() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(FILES.map((url) => new Request(url, { cache: "reload" })));
  await globalThis.skipWaiting();
}

async function deleteOldCaches() {
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => name.startsWith(PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)),
  );
}

async function matchCached(request) {
  const cache = await caches.open(CACHE_NAME);
  return cache.match(request, { ignoreSearch: true });
}

async function loadPage(request) {
  try {
    return await globalThis.fetch(request);
  } catch (error) {
    const page = await matchCached("/");
    if (!page) throw error;
    return page;
  }
}

async function loadFile(request) {
  const cached = await matchCached(request);
  return cached ? new Response(cached.body, cached) : globalThis.fetch(request);
}

globalThis.addEventListener("install", (event) => {
  event.waitUntil(install());
});

globalThis.addEventListener("activate", (event) => {
  event.waitUntil(deleteOldCaches());
});

globalThis.addEventListener("fetch", (event) => {
  const { request } = event;
  if (
    request.method !== "GET" ||
    new URL(request.url).origin !== location.origin
  ) {
    return;
  }
  event.respondWith(
    request.mode === "navigate" ? loadPage(request) : loadFile(request),
  );
});
