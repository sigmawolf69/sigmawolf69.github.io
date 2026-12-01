# JW iframe request blocker

This unpacked Manifest V3 Chrome extension blocks all requests to:

- `prd.jwpltx.com`
- `entitlements.jwplayer.com`
- `ssl.p.jwpcdn.com`

Because the rules run in Chrome's network layer, they also apply to requests created inside cross-origin iframes. The domain rules include the `ping.gif` and `vast.js` URLs previously identified, regardless of query parameters or versioned paths.

## Install locally

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode**.
3. Select **Load unpacked**.
4. Choose this folder: `tools/chrome-jw-blocker`.
5. Reload the website tab with the browser's cache disabled or use a hard refresh.

Use the extension's switch on `chrome://extensions` to enable or disable all rules.

## Verify

Open Chrome DevTools, select **Network**, reload the video page, and search for:

```text
jwpltx
jwplayer
jwpcdn
```

Blocked entries may appear as `net::ERR_BLOCKED_BY_CLIENT`. The player may fail if it requires an entitlement or core script from one of these domains. If that happens, remove only the rule for the required domain rather than weakening the other rules.

## Add another domain

Copy one object in `rules.json`, assign it a new unique numeric `id`, and change its `urlFilter` to an anchored domain rule such as:

```json
"urlFilter": "||example.com/"
```

Return to `chrome://extensions` and press the extension's reload button after editing its files.
