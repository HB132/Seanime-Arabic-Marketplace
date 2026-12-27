# AnimeSlayer.to for Seanime

This provider targets the website supplied for this integration: https://animeslayer.to/ios

## Data flow

1. Search uses the site's `/api/search.php?q=` endpoint, then falls back to its HTML search page and decodes XOR/Base64 `data-href` values.
2. Episode discovery reads `const episodes = [...]` when present, supports `episodesData = [...]` player pages, and has a fallback for encoded `/e/<slug>#<token>` links.
3. Playback fetches the actual `/e/` page, reads page-specific `name`, `san`, `mwsem`, and `bool` constants, performs the two-stage Flare handshake, decrypts the server map, and extracts MP4/HLS URLs from returned player pages.

## Seanime HTTP compatibility

The provider's User-Agent now matches Seanime's Chrome 120 TLS impersonation. If an AnimeSlayer request fails or returns an access challenge, it retries with Seanime's standard HTTP client (without the Cloudflare bypass/Chrome impersonation). HTTP status, response length, and the actual request failure are logged so a rejected promise is no longer opaque.

## Checks

- The original parser and mocked playback tests for 0.3.0 remain applicable to the unchanged parsing and Flare logic.
- 0.3.1 changes only request compatibility and diagnostics; it does not alter episode parsing or the Flare decryption flow.
- Seanime's Goja fetch binding was checked directly: it supports the `noCloudflareBypass` request option and exposes response `status` and `text()`.

**Not verified:** successful live HTTP access from the user's machine or final playback inside the user's Seanime installation.
