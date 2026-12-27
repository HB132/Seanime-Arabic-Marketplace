# WitAnime (Gate Fix) for Seanime

## Version 1.0.5 — playback rollback

This release restores the exact playback-resolution code from the previously confirmed working 1.0.2 version. The experimental 1.0.3/1.0.4 server-selection, timeout, and per-server gate changes have been rolled back because they caused slower or inconsistent episode loading.

Retained fixes from 1.0.2:
- Sends no `Referer` header to the stream-gate endpoint.
- Uses `redirect: "manual"` to capture hoster redirects.
- Resolves relative redirects and iframe URLs against the gate page.
- Handles direct MP4/HLS redirects without reading an entire media file as text.
- Logs host extraction failures.

## Install

Add this marketplace URL in Seanime:

`https://raw.githubusercontent.com/HB132/Seanime-Arabic-Marketplace/main/WitAnime-Fixed/marketplace.json`

Then update **WitAnime (Gate Fix)** to version **1.0.5**.

## Note

This is a rollback to the previously confirmed working playback flow. It is not a claim that every hoster or every episode has been independently live-tested.
