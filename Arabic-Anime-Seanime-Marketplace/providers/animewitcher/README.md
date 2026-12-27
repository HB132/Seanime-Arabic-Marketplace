# AnimeWitcher for Seanime

Version 2.0.0 uses AnimeWitcher's current app backend instead of scraping the obsolete Vidtube website.

- Search: Algolia `series` index.
- Latest page: Algolia `recent` index.
- Episodes: Firestore `anime_list/{id}/episodes_summery/summery`.
- Playback servers: Firestore `servers2/all_servers` with a `servers` fallback.
- Server link resolution supports the current server metadata and generic Seanime extractors.

Playback extraction still depends on the server host and must be verified in the user's Seanime installation.
