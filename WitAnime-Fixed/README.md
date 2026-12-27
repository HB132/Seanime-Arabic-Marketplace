# WitAnime (Gate Fix) for Seanime

A focused repair of VoltNR7's WitAnime 1.0.0 TypeScript provider.

## What changed in 1.0.4
- Reads the server-specific `gateUrl` and `referrerPolicy` returned by the source endpoint instead of assuming one gate URL/policy for every episode.
- Logs HTTP 429 and other source/gate failures clearly.
- Retains the 1.0.3 faster first-working-server behavior.

## What changed in 1.0.3
- Reduced the per-request timeout from 30 to 18 seconds.
- Tries at most three hosters and stops when the first one returns playable media.
- Reduced the pause between failed hosters to 400 ms.
- Keeps the site's required 1.4-second wait before requesting the source manifest.

## What changed in 1.0.2
- Removed the `Referer` header from the `stream-gate` request. WitAnime's current upstream implementation explicitly opens this gate with no referrer.
- Uses Seanime's supported `redirect: "manual"` fetch option to capture the gate's `Location` response header and resolve the external hoster.
- Resolves relative iframe/redirect URLs against the gate page, not the Witanime homepage.
- Handles direct MP4/HLS redirects without downloading the media response as text.
- Logs an individual host extraction failure instead of silently discarding all diagnostics.

## Install
Add this one-provider marketplace URL in Seanime:

`https://raw.githubusercontent.com/HB132/Seanime-Arabic-Marketplace/main/WitAnime-Fixed/marketplace.json`

Then install **WitAnime (Gate Fix)**.

## Important limitation
This fixes the missing no-referrer/redirect behavior in the gate stage. It does not add Android WebView support to Seanime's Goja runtime. If WitAnime refuses the initial HTTP request to its watch page or `/sources` endpoint, the provider may still fail at that earlier stage. Playback has not been live-tested inside the user's Seanime installation.
