# Four-hour random gallery Worker

Every four hours, the Worker recursively scans `socialupload/sfw/` and `socialupload/nsfw/` in the `himages` R2 bucket.

- `socialupload/manifest.json` inventories both folders, including nested objects, videos, and sidecar files. It records object metadata and adds gallery fields for recognized media.
- `socialupload/random-media.json` contains up to 40 distinct images sampled from the combined folders. The website reads this selection through the Worker's `/images` endpoint. The root endpoint serves the same feed.
- The Worker's `/photos` endpoint exposes every image in the saved inventory. The Photos tab uses this endpoint and falls back to the saved manifest or the root feed for older deployments.

## Deploy

1. Edit `wrangler.jsonc`.
2. Verify that the R2 binding points to the bucket used by the uploader.
3. Replace `PUBLIC_BASE_URL` with the bucket's public custom domain.
4. Replace `ALLOWED_ORIGIN` with your website origin for stricter CORS, or leave `*` for public reading.
5. Run `npm install` in this folder.
6. Run `npx wrangler login` and approve Cloudflare access.
7. Run `npm run deploy`.
8. Copy the deployed URL, normally `https://random-gallery-api.<subdomain>.workers.dev/images`.
9. In GitHub repository **Settings → Secrets and variables → Actions → Variables**, set `VITE_GALLERY_MANIFEST_URL` to that `/images` URL.
10. Trigger the website deployment once. Later Python uploads become eligible for the next four-hour selection automatically.

Direct R2 credentials are never stored in this Worker project. The Worker accesses the bucket through its R2 binding.

## Enable Photo Jiggle export for gallery images

The gallery manifest and the image files are served separately. Photo Jiggle needs CORS on the R2 image responses so the browser can record the canvas.

From this folder, check the existing bucket policy:

```sh
npx wrangler r2 bucket cors list himages
```

If the bucket already has rules, merge their required origins, methods, and headers into `cors.json` before applying it. The set command replaces the existing policy.

```sh
npx wrangler r2 bucket cors set himages --file cors.json
```

Purge cached gallery image URLs for the R2 custom domain in Cloudflare if they still return the old headers. Verify an image URL with the website's origin in the request:

```sh
curl -I -H "Origin: https://hentaititties.com" "<gallery-image-url>"
```

The response should include `Access-Control-Allow-Origin: https://hentaititties.com`. Reopen the editor and export a gesture using that image.
