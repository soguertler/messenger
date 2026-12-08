import type { MatrixClient } from "@/lib/matrix";

const cachesByClient = new WeakMap<MatrixClient, Map<string, HTMLCanvasElement>>();
const iconSize = 64;
const cacheSize = 64;
const opaqueCacheSize = 12;
const workerPath = "/widget-icon-worker.js";
let workerReady: Promise<boolean> | undefined;

function cacheName(store: string) {
  return `messenger-widget-icons:${encodeURIComponent(store)}`;
}

export async function clearWidgetIconCache(store: string) {
  const name = cacheName(store);
  await navigator.locks.request(name, () => globalThis.caches?.delete(name));
}

export function widgetIconCache(client: MatrixClient) {
  let cache = cachesByClient.get(client);
  if (!cache) {
    cache = new Map();
    cachesByClient.set(client, cache);
  }
  return cache;
}

async function openWidgetIconCache(store: string, key: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const filename = Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const url = new URL(
    `/_messenger/widget-icons/${encodeURIComponent(store)}/${filename}`,
    location.origin,
  );
  const name = cacheName(store);
  return {
    name,
    cache: await globalThis.caches.open(name),
    png: url.href + ".png",
    opaque: url.href + ".opaque",
  };
}

type PersistentCache = Awaited<ReturnType<typeof openWidgetIconCache>>;

async function startIconWorker() {
  const serviceWorker = navigator.serviceWorker;
  if (!serviceWorker) return false;
  const workerUrl = new URL(workerPath, location.origin).href;
  const registration = await serviceWorker.getRegistration();
  const worker = registration?.active ?? registration?.waiting ?? registration?.installing;
  if (worker && worker.scriptURL !== workerUrl) return false;
  if (!registration) await serviceWorker.register(workerPath);
  if (serviceWorker.controller?.scriptURL === workerUrl) return true;
  return new Promise<boolean>((resolve) => {
    const timeout = setTimeout(() => finish(false), 2000);
    function finish(ready: boolean) {
      clearTimeout(timeout);
      serviceWorker.removeEventListener("controllerchange", check);
      resolve(ready);
    }
    function check() {
      if (serviceWorker.controller?.scriptURL === workerUrl) finish(true);
    }
    serviceWorker.addEventListener("controllerchange", check);
    check();
  });
}

function enableOpaqueCache() {
  workerReady ??= startIconWorker()
    .catch(() => false)
    .then((ready) => {
      if (!ready) workerReady = undefined;
      return ready;
    });
  return workerReady;
}

function remember(cache: Map<string, HTMLCanvasElement>, key: string, icon: HTMLCanvasElement) {
  cache.set(key, icon);
  if (cache.size > cacheSize) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return icon;
}

async function drawIcon(src: string, signal: AbortSignal, cors = false) {
  signal.throwIfAborted();
  const image = new Image();
  image.referrerPolicy = "no-referrer";
  if (cors) image.crossOrigin = "anonymous";
  const cancel = () => image.removeAttribute("src");
  signal.addEventListener("abort", cancel, { once: true });
  try {
    image.src = src;
    await image.decode();
    signal.throwIfAborted();
    if (!image.naturalWidth || !image.naturalHeight) return undefined;
    const icon = document.createElement("canvas");
    icon.width = icon.height = iconSize;
    const scale = iconSize / Math.max(image.naturalWidth, image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    icon
      .getContext("2d")
      ?.drawImage(image, (iconSize - width) / 2, (iconSize - height) / 2, width, height);
    return icon;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export async function readWidgetIcon(client: MatrixClient, key: string, signal: AbortSignal) {
  const cache = widgetIconCache(client);
  const existing = cache.get(key);
  if (existing) return existing;
  const storage = await openWidgetIconCache(client.store, key);
  const png = await storage.cache.match(storage.png);
  let icon: HTMLCanvasElement | undefined;
  if (png) {
    const src = URL.createObjectURL(await png.blob());
    try {
      icon = await drawIcon(src, signal);
    } finally {
      URL.revokeObjectURL(src);
    }
  } else if ((await storage.cache.match(storage.opaque)) && (await enableOpaqueCache())) {
    icon = await drawIcon(storage.opaque, signal);
  }
  if (icon) return remember(cache, key, icon);
  return undefined;
}

async function saveIcon(
  storage: PersistentCache,
  url: string,
  response: Response,
  signal: AbortSignal,
) {
  await navigator.locks.request(storage.name, { signal }, async () => {
    const isOpaque = response.type === "opaque";
    const entries = (await storage.cache.keys()).filter(
      (entry) => entry.url.endsWith(".opaque") === isOpaque && entry.url !== url,
    );
    const limit = isOpaque ? opaqueCacheSize : cacheSize;
    for (const entry of entries.slice(0, Math.max(0, entries.length + 1 - limit)))
      await storage.cache.delete(entry);
    signal.throwIfAborted();
    await storage.cache.put(url, response);
  });
}

export async function cacheWidgetIcon(
  client: MatrixClient,
  key: string,
  src: string,
  signal: AbortSignal,
) {
  const cache = widgetIconCache(client);
  const existing = cache.get(key);
  if (existing) return existing;
  const remote = /^https?:/.test(src);
  const storage = await openWidgetIconCache(client.store, key).catch(() => undefined);
  const clean = await drawIcon(src, signal, remote).catch(() => undefined);
  if (clean) {
    remember(cache, key, clean);
    if (storage && !signal.aborted) {
      const png = await new Promise<Blob | null>((resolve) => clean.toBlob(resolve));
      if (png && !signal.aborted)
        await saveIcon(storage, storage.png, new Response(png), signal).catch(() => undefined);
    }
    return clean;
  }
  signal.throwIfAborted();
  if (!remote) return;
  if (storage && (await enableOpaqueCache())) {
    const icon = await (async () => {
      const response = await fetch(src, {
        mode: "no-cors",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal,
      });
      if (response.type !== "opaque") return;
      await saveIcon(storage, storage.opaque, response, signal);
      const decoded = await drawIcon(storage.opaque, signal).catch(() => undefined);
      if (!decoded && !signal.aborted) await storage.cache.delete(storage.opaque);
      return decoded;
    })().catch(() => undefined);
    if (icon) return remember(cache, key, icon);
  }
  const fallback = await drawIcon(src, signal);
  if (fallback) return remember(cache, key, fallback);
  return undefined;
}
