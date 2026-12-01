interface Env {
  GALLERY_BUCKET: R2Bucket;
  PUBLIC_BASE_URL: string;
  IMAGE_PREFIX: string;
  MANIFEST_KEY: string;
  SELECTION_KEY: string;
  ALLOWED_ORIGIN: string;
}

type GalleryMedia = {
  id: string;
  slug: string;
  title: string;
  url: string;
  type: "image" | "video";
};
type Selection = {
  version: number;
  updatedAt: string;
  expiresAt: string;
  total: number;
  images: GalleryMedia[];
};
const FOUR_HOURS = 4 * 60 * 60 * 1000;
const TOTAL_IMAGES = 40;
const categories = ["sfw", "nsfw"] as const;
type ManifestEntry = {
  key: string;
  size: number;
  etag: string;
  uploadedAt: string;
  media?: GalleryMedia;
};
type ManifestFolders = Record<(typeof categories)[number], ManifestEntry[]>;
const jsonMetadata = {
  httpMetadata: { contentType: "application/json", cacheControl: "no-store" },
};
const videoPattern = /\.(?:mp4|webm|mov|m4v|ogv)$/i;
const mediaPattern = /\.(?:png|jpe?g|gif|webp|avif|svg|mp4|webm|mov|m4v|ogv)$/i;
const encodePath = (value: string) =>
  value.split("/").map(encodeURIComponent).join("/");
const title = (key: string) => {
  const file = key.split("/").pop() || key;
  return file
    .replace(/-[a-f0-9]{12}(?=\.[^.]+$)/i, "")
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
};
const shuffle = <T>(items: T[]) => {
  for (let index = items.length - 1; index > 0; index--) {
    const target = Math.floor(Math.random() * (index + 1));
    [items[index], items[target]] = [items[target], items[index]];
  }
  return items;
};

function response(selection: Selection, env: Env) {
  const ttl = Math.max(
    0,
    Math.min(
      14400,
      Math.floor((Date.parse(selection.expiresAt) - Date.now()) / 1000),
    ),
  );
  return new Response(JSON.stringify(selection), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": env.ALLOWED_ORIGIN || "*",
      "cache-control": ttl ? `public, max-age=${ttl}, s-maxage=${ttl}` : "no-store",
      "x-gallery-expires": selection.expiresAt,
    },
  });
}

async function readCurrent(env: Env) {
  const stored = await env.GALLERY_BUCKET.get(env.SELECTION_KEY);
  if (!stored) return null;
  try {
    return await stored.json<Selection>();
  } catch {
    return null;
  }
}

async function createSelection(env: Env): Promise<Selection> {
  const prefix = `${env.IMAGE_PREFIX.replace(/^\/+|\/+$/g, "")}/`;
  const baseUrl = env.PUBLIC_BASE_URL.replace(/\/$/, "");
  const folders: ManifestFolders = { sfw: [], nsfw: [] };
  const candidates: GalleryMedia[] = [];

  for (const category of categories) {
    const categoryPrefix = `${prefix}${category}/`;
    let cursor: string | undefined;
    do {
      const page = await env.GALLERY_BUCKET.list({
        prefix: categoryPrefix,
        cursor,
        limit: 1000,
      });
      for (const object of page.objects) {
        const { key, size, etag, uploaded } = object;
        const relative = key.slice(prefix.length);
        const media: GalleryMedia | undefined = mediaPattern.test(key)
          ? {
              id: key,
              slug: encodeURIComponent(relative),
              title: title(key),
              url: `${baseUrl}/${encodePath(key)}`,
              type: videoPattern.test(key) ? "video" : "image",
            }
          : undefined;
        folders[category].push({
          key,
          size,
          etag,
          uploadedAt: uploaded.toISOString(),
          media,
        });
        if (media?.type === "image") candidates.push(media);
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }

  const now = new Date();
  const expires = new Date((Math.floor(now.getTime() / FOUR_HOURS) + 1) * FOUR_HOURS);
  const images = shuffle(candidates).slice(0, TOTAL_IMAGES);
  const selection = {
    version: 3,
    updatedAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    total: images.length,
    images,
  };
  const manifest = {
    version: 1,
    updatedAt: selection.updatedAt,
    prefix,
    selectionKey: env.SELECTION_KEY,
    folders,
  };
  await env.GALLERY_BUCKET.put(env.MANIFEST_KEY, JSON.stringify(manifest), jsonMetadata);
  await env.GALLERY_BUCKET.put(env.SELECTION_KEY, JSON.stringify(selection), jsonMetadata);
  return selection;
}

async function allPhotos(env: Env) {
  let stored = await env.GALLERY_BUCKET.get(env.MANIFEST_KEY);
  if (!stored) {
    await createSelection(env);
    stored = await env.GALLERY_BUCKET.get(env.MANIFEST_KEY);
    if (!stored) throw new Error("Photo manifest is unavailable");
  }
  const { updatedAt, folders } = await stored.json<{
    updatedAt: string;
    folders: ManifestFolders;
  }>();
  const images = categories.flatMap((category) =>
    folders[category].flatMap(({ media }) => media?.type === "image" ? [media] : []),
  );
  return Response.json({ updatedAt, total: images.length, images }, {
    headers: {
      "access-control-allow-origin": env.ALLOWED_ORIGIN || "*",
      "cache-control": "public, max-age=60",
    },
  });
}

export default {
  async fetch(
    request: Request,
    env: Env,
    context: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": env.ALLOWED_ORIGIN || "*",
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-max-age": "86400",
        },
      });
    if (
      request.method !== "GET" ||
      (url.pathname !== "/" && url.pathname !== "/images" && url.pathname !== "/photos")
    )
      return new Response("Not found", { status: 404 });
    try {
      if (url.pathname === "/photos") return await allPhotos(env);
      const cache = caches.default,
        cacheUrl = new URL(request.url);
      cacheUrl.searchParams.set("media-version", "3");
      const cacheKey = new Request(cacheUrl.toString(), request),
        cached = await cache.match(cacheKey);
      if (cached) return cached;
      const selection = (await readCurrent(env)) ?? (await createSelection(env));
      const fresh = response(selection, env);
      if (Date.parse(selection.expiresAt) > Date.now())
        context.waitUntil(cache.put(cacheKey, fresh.clone()));
      return fresh;
    } catch (error) {
      return Response.json(
        {
          error: "Gallery temporarily unavailable",
          detail: error instanceof Error ? error.message : "Unknown error",
        },
        {
          status: 500,
          headers: {
            "access-control-allow-origin": env.ALLOWED_ORIGIN || "*",
            "cache-control": "no-store",
          },
        },
      );
    }
  },
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    await createSelection(env);
  },
};
