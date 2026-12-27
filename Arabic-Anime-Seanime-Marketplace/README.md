# Arabic Anime Seanime Marketplace

A collection of independent Arabic onlinestream providers for Seanime.

## Included providers

- **Anime3rb** (`anim3rb`) — 1.2.0
- **Anime4up** (`anime4up`) — 1.4.0
- **Animerco** (`animerco`) — 1.4.0
- **Anime-Phoenix** (`anime-phoenix`) — 1.2.0
- **AnimeRift** (`anime-rift`) — 1.3.0
- **AnimeWitcher** (`animewitcher`) — 1.5.0
- **Witanime** (`witanime`) — 1.4.0
- **AnimeSlayer** (`anime-slayer-hb132`) — 0.1.0

## Install

Add this Marketplace URL in Seanime:

```
https://raw.githubusercontent.com/HB132/Seanime-Arabic-Marketplace/main/Arabic-Anime-Seanime-Marketplace/marketplace.json
```

## Important compatibility note

Each imported Seanime JavaScript payload keeps `getSettings()` and includes a `getEpisodeServers()` alias to handle both method names found in Seanime's provider integration code.

## Validation status

The imported upstream conversions are automatically generated and marked `NEEDS_REVIEW`; they have not been tested on your Seanime installation. AnimeSlayer is an experimental port with a narrower extractor than the original CloudStream implementation. Test providers individually; installation success does not guarantee stream extraction.

AnimeBlkom, AnimeLek, AnimeZid and additional Arabic sources are not included yet because I did not find a ready Seanime-compatible implementation I could safely add without inventing extraction code.
