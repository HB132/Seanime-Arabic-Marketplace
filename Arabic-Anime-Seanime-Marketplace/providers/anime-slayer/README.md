# AnimeSlayer.to for Seanime

This provider targets the website supplied for this integration: https://animeslayer.to/ios

## Data flow

1. Search uses the site's `/api/search.php?q=` endpoint, then falls back to its HTML search page and decodes XOR/Base64 `data-href` values.
2. Episode discovery reads `const episodes = [...]` when present, supports `episodesData = [...]` player pages, and has a fallback for encoded `/e/<slug>#<token>` links.
3. Playback fetches the actual `/e/` page, reads page-specific `name`, `san`, `mwsem`, and `bool` constants, performs the two-stage Flare handshake, decrypts the server map, and extracts MP4/HLS URLs from returned player pages.

The provider uses the site's own XOR keys and Flare flow. It is not the older `anslayer.com` Android-app API.

## Checks

- JavaScript syntax check passed.
- Synthetic tests passed for search-result mapping, title-page episode parsing, encoded episode-link parsing, Arabic `شاهد الان` CTA selection, and two-stage mocked playback handshake.
- Compatibility check confirmed the provider no longer uses `new URL`, `Array.from`, `String.prototype.matchAll`, or `String.prototype.padStart`.
- Seanime's provider contract and Goja Fetch/LoadDoc bindings were checked against the Seanime source.

**Not verified:** live HTTP access to the site's API/Flare services and playback inside the user's Seanime installation. Treat as experimental until the in-app test confirms it.
