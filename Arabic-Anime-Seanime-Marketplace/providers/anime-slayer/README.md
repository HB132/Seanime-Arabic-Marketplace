# AnimeSlayer.to for Seanime

This provider targets the website supplied for this integration:

- Website: https://animeslayer.to/ios
- Search: the site's `/api/search.php` endpoint, with an HTML-search fallback.
- Episodes: title-page `episodes` data decoded with the site's XOR/Base64 link format; it also supports the `episodesData` player-page format.
- Playback: follows the page-specific Flare handshake, decrypts the returned server map, then reads direct MP4/HLS sources from the selected server pages.

This is a separate implementation from the legacy `anslayer.com` Android-app API.

Validation performed: JavaScript syntax check, synthetic episode-link decoding/parsing, and a mocked player-server handshake. Live HTTP requests to the website and playback inside Seanime have **not** been verified, so this should still be treated as experimental until tested in the app.
