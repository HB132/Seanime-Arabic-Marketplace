# AnimeBlkom for Seanime

Arabic online-stream provider for Seanime (version 0.1.1).

## Install
Add the Arabic Anime Marketplace in Seanime, then install **AnimeBlkom**. The provider ID is `animeblkom-hb132`.

Website mirrors used by the provider:
- https://animeblkom.net
- https://animeblkom.tv
- https://blkom.com

## Implementation
The provider follows the published AniYomi AnimeBlkom source structure:
- Search: `/search?query=...`
- Anime cards: `div.contents div.poster > a`
- Episodes: `ul.episodes-links li a`
- Server links: `span.server a[data-src]`
- Site-hosted video: `.vid4up` / Blkom source elements
- Other supported embeds: generic MP4/HLS and nested iframe extraction

It tries the available mirrors when the requested page is hosted on an AnimeBlkom mirror. It does not attempt to bypass a browser CAPTCHA challenge.

## Verification
JavaScript syntax and parsing logic can be checked locally. Live Seanime playback is not yet confirmed; site mirrors, server markup and video hosts can change independently.
