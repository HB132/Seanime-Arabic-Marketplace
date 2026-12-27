# AnimeSlayer.to for Seanime

This provider targets https://animeslayer.to/ios.

## Data flow

1. Search uses the site's `/api/search.php?q=` endpoint, with HTML search fallback and XOR/Base64 decoding of `data-href`.
2. Episode discovery reads `const episodes = [...]`, supports `episodesData = [...]`, and falls back to encoded `/e/<slug>#<token>` links.
3. Playback reads the episode-page constants, performs the two-stage Flare handshake, decrypts the returned server map, and extracts MP4/HLS sources from player pages.

## HTTP compatibility

Version 0.3.2 changes title-page, player-page, and episode-page HTML requests to use Seanime's ordinary HTTP client (without the Chrome-impersonation/Cloudflare-bypass client), omits the implicit `Referer`, and uses the Chrome 122 User-Agent found in an independently maintained AnimeSlayer implementation. Search continues using the previously working request path. Errors are logged with their detailed request reason.

## Validation

- JavaScript syntax check passed.
- Synthetic HTTP fallback and episode parser tests passed in the previous version.
- The 0.3.2 code changes were compile-checked.
- Seanime's Goja fetch binding supports `noCloudflareBypass`.

**Not verified:** live HTTP access to AnimeSlayer from the user's machine and playback inside Seanime.
