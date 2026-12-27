# Anime3rb for Seanime

Arabic onlinestream provider for https://anime3rb.com.

## Install
Add this marketplace URL in Seanime:

```
https://raw.githubusercontent.com/HB132/Seanime-Arabic-Marketplace/main/Anime3rb-Seanime-Provider/marketplace.json
```

Then install **Anime3rb**.

## Playback
The provider reads the episode page's Livewire player URL, opens the vid3rb player, and extracts source URLs not marked as premium.

The site advertises its Stremio/Nuvio integration as a premium-member feature. This provider intentionally does not attempt to unlock or bypass premium-only sources.

## Notes
This is a first implementation and has not yet been tested inside the user's Seanime installation. Anime3rb may change its page structure or apply rate limits.
