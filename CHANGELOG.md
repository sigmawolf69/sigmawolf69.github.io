# Website changelog

## Current project features

This inventory describes the current repository, including the unreleased changes below.

### Video library and playback

- Home page with a featured video, Latest, Trending, and Random carousels, plus previews of categories, brands, and gallery media.
- Live search by title, tag, or brand, with category and brand filters, latest and trending sorts, result counts, pagination, and shareable search URLs.
- Dedicated category and brand directories, a Random shortcut, and a parallel `/noads` route for browsing without the site's ad placements.
- Embedded video playback with fullscreen and picture-in-picture permissions where supported, plus episode details, descriptions, views, linked tags and brands, related episodes, and discovery carousels.
- Remote video catalog with IndexedDB caching and a bundled deployment fallback.

### Personal library

- The profile icon stays visible in the desktop and mobile header and opens `/user`, where saved items appear as thumbnail cards.
- Videos and gallery items support likes, dislikes, favorites, and custom lists. Rename custom lists, reorder their items, or move and copy multiple selections. The clock icon on video pages toggles the built-in Watch Later list.
- IndexedDB stores library data in the current browser. Activity history groups entries by local date and loads 50 at a time in a scrollable panel.
- JSON backups include the full activity history and list order. Preview and merge a backup with either reaction preference, or confirm a full replacement.

### Photos and Photo Jiggle

- Rotating home gallery and a randomized Photos collection with a Load more button. The full inventory loads through the gallery Worker, with manifest and legacy-feed fallbacks.
- Still-image and video detail views with previous and next navigation, keyboard shortcuts, and playback, mute, seek, and fullscreen controls for gallery videos.
- Basic tap-and-drag jiggle in the still-image viewer. The full `/jiggle` editor accepts a local file, drag and drop, or a photo from the current gallery. Gallery cards and detail views link directly to the editor.
- Soft, Rubber, and Jelly presets with effect area, strength, and jiggle-time sliders. The browser remembers preferences.
- Paint masking with adjustable brush size, eraser, undo, and clear. A single gesture moves the painted regions together.
- Looping replay of the last gesture and video download in a browser-supported format. Export of remote gallery images depends on CORS. Local photos are processed on the device.
- Fullscreen preview on phones and desktop, with a collapsible controls panel.

### BlurShield

- Local batch photo redaction with rectangular and elliptical regions, blur, pixelation, and solid covers.
- Per-region adjustments, area deletion, undo and redo, previews for multiple images, and export of one redacted image or the batch as a ZIP.

### Website presentation

- Responsive navigation and layouts, light and dark themes, mobile-sized touch targets, and reduced-motion support for route transitions.
- Configurable click effects, idle mascot, edge characters, and optional video start sounds.
- Route-specific metadata, canonical URLs, analytics integration, custom-domain GitHub Pages deployment, generated sitemap, and direct-link routing through the static 404 page.

### Workers, tooling, and companion apps

- Cloudflare gallery Worker that scans nested R2 folders, writes a full inventory and a four-hour rotation of up to 40 images, and exposes endpoints for both feeds.
- Cloudflare video-catalog Worker with staged refreshes, progress and status reporting, and atomic publication to R2. A token can enable manual refreshes.
- Local R2 media uploader with image compression, direct video upload, and manifest generation, alongside the catalog scraper and generation scripts.
- Configurable site request blocking with generated Brave list data and a separate unpacked Chrome extension for selected player requests.
- Standalone Android Jetpack Compose and iOS SwiftUI apps with bundled catalogs, native browsing, and embedded playback. Earlier static website pages remain in the repository.

## Unreleased

- Added a portrait-mode Fit height option on mobile. Jiggle and paint at the expanded size, or use Pan photo to swipe horizontally.

- Added an edge-to-edge Photo Jiggle workspace that preserves the current photo, paint mask, and replay while toggling fullscreen. Controls start hidden in fullscreen and can be opened without leaving the preview.

- A single tap or drag moves all painted regions together, including regions far apart. Soft brush edges still blend the motion into the photo. Replay and export use the same movement.
- Added a dedicated photo editor with local file selection and gallery image shortcuts. Renamed it Photo Jiggle and moved it to `/jiggle`, with a redirect from `/wobble`.
- Enabled basic jiggle by default in the still-image viewer. The **Jiggle** button opens the same photo in the full editor.
- Added effect area, strength, and duration sliders, plus Soft, Rubber, and Jelly motion presets. Preferences are saved in the browser.
- Added paint masking, adjustable brush size, eraser, undo, and clear.
- Added tap-to-jiggle, looping gesture replay, and video export. Gallery export requests a CORS-enabled copy of the still image using a cache key specific to the site origin.
- Redesigned the editor with a large preview, a desktop controls panel, and a stacked mobile layout.
- Added the Photos tab and a gallery picker in Photo Jiggle. The Photos tab uses the full Worker feed, while the home carousel uses the rotating selection. The sitemap includes both Photos and Photo Jiggle.
- Updated the gallery Worker to inventory nested files in both gallery folders and publish a separate random selection of up to 40 images every four hours.
- Enlarged mobile tap targets, switched gallery arrows to SVG icons, and added a native fullscreen fallback for gallery video.

## December 2026

- Added the browser-local User library, accessible from the profile icon on desktop and mobile. Added saved media cards, animated reaction controls, and activity history with one IndexedDB record per event. Existing activity migrates to the new store automatically. (`0c4eedc`)
- Added one-tap Watch Later, custom list renaming and ordering, and bulk move and copy. Added JSON merge previews and a choice between this browser's reactions and the backup's for conflicts. Repeated merges skip duplicate activity entries. (`869538d`)

## November 2026

- Added an optional site network blocker with generated Brave list data and a refresh script. Updated the scraper, frontend integration, and build configuration. (`926b906`, `6bae32d`)
- Refreshed the public sitemap. (`9c373a3`)

## September–October 2026

- Added image carousels and detail viewing, local gallery samples, and an R2 uploader and Worker for rotating the public gallery. Extended the gallery to support video previews and player controls. (`b39db3e`, `876420a`, `f951808`, `41ad28e`)
- Added site animation and mascot effects, then refined the gallery and site styling. (`b39db3e`, `fe7f80f`, `fd3efce`)
- Added a Cloudflare Worker to refresh the video catalog from the scrape source. (`65fb982`)
- Updated the GitHub Pages build and sitemap generation, including deployment checks and catalog-driven URLs. (`fe7f80f`, `d5d066a`, `08bd1d2`, `54ed0f4`)

## August 2026

- Migrated the main website from static HTML to React and Vite. Added catalog generation and Pages deployment, refreshed search and navigation, and archived the previous HTML pages. (`6ab6ba8`, `98e1f4f`, `7236b12`, `0793895`)
- Added standalone Android Jetpack Compose and iOS SwiftUI projects with bundled catalogs and native browsing. (`6075b48`)
- Added BlurShield for browser-based photo redaction and refined its interface and integration with the website. (`1086d21` through `1fe0cdc`)
- Refined desktop and mobile styling and shared button controls. (`4e3713e` through `daac673`)

## 2025

- Updated video catalog data and legacy watch-page behavior, including the ad-free viewer. (`e98e615`, `cffa8d7`)

## 2024

- Launched the original static video site and configured its custom domain. Added latest and trending listings, search, categories, brands, and random browsing. (`6599f0d` through `ee040ab`)
- Refreshed the static UI and catalog data and fixed video selection disappearing on page reload. (`5112646` through `baba4fe`)
- Added ad-free static pages and continued updating search, random browsing, video links, and playback. (`fcb0562` through `95bb377`)
