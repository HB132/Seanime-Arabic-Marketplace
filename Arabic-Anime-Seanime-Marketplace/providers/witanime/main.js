/// <reference path="../../../seanime/types/seanime-env.d.ts" />
// ============================================================================
// AUTO-GENERATED SEANIME EXTENSION FROM CLOUDSTREAM (.cs3)
// Plugin ID: Witanime
// Original Class: WitAnimePlugin
// Strategy Used: STRATEGY_3_DEX_STRING_IR
// ============================================================================
// Cloudstream-to-Seanime Goja Runtime Compatibility Layer
// Injected into converted TypeScript extensions to bridge Cloudstream Kotlin idioms cleanly inside Goja.
class CsCompat {
    static fixUrl(url, baseUrl) {
        if (!url)
            return "";
        if (url.startsWith("http://") || url.startsWith("https://"))
            return url;
        if (url.startsWith("//"))
            return "https:" + url;
        const cleanBase = baseUrl.replace(/\/+$/, "");
        if (url.startsWith("/"))
            return cleanBase + url;
        return cleanBase + "/" + url;
    }
    static fixUrlNull(url, baseUrl) {
        if (!url)
            return null;
        return CsCompat.fixUrl(url, baseUrl);
    }
    static base64Decode(input) {
        try {
            if (typeof atob === "function")
                return atob(input);
            return CryptoJS.enc.Base64.parse(input).toString(CryptoJS.enc.Utf8);
        }
        catch {
            return "";
        }
    }
    static base64Encode(input) {
        try {
            if (typeof btoa === "function")
                return btoa(input);
            return CryptoJS.enc.Base64.stringify(CryptoJS.enc.Utf8.parse(input));
        }
        catch {
            return "";
        }
    }
    static unpackJs(packed) {
        // Unpacks Dean Edwards p,a,c,k,e,r obfuscated JS blocks without dynamic code execution
        const match = packed.match(/\x7d\('(.*)',\s*(\d+),\s*(\d+),\s*'(.*)'\.split\('\|'\)/s);
        if (!match)
            return packed;
        let payload = match[1];
        const radix = parseInt(match[2], 10);
        const count = parseInt(match[3], 10);
        const symtab = match[4].split("|");
        const encodeBase = (num, base) => {
            const chars = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
            if (num < base)
                return num < 36 ? num.toString(36) : chars[num];
            return encodeBase(Math.floor(num / base), base) + (num % base < 36 ? (num % base).toString(36) : chars[num % base]);
        };
        for (let i = count - 1; i >= 0; i--) {
            if (symtab[i]) {
                const token = encodeBase(i, radix);
                payload = payload.replace(new RegExp("\\b" + token + "\\b", "g"), symtab[i]);
            }
        }
        return payload;
    }
    static async fetchWithMirrorFallback(pathOrUrl, domains, options = {}) {
        let lastErr = null;
        for (const domain of domains) {
            const targetUrl = pathOrUrl.startsWith("http") ? pathOrUrl : CsCompat.fixUrl(pathOrUrl, domain);
            try {
                const res = await fetch(targetUrl, options);
                const text = await res.text();
                const blocked = /cf-browser-verification|cf-chl-|just a moment|checking your browser|verify you are human|enable javascript/i.test(text);
                if (res.status >= 200 && res.status < 400 && !blocked) {
                    return { text, url: targetUrl, status: res.status };
                }
            }
            catch (e) {
                lastErr = e;
            }
        }
        throw lastErr || new Error("All mirror domains failed for " + pathOrUrl);
    }
    static inferQuality(labelOrUrl) {
        const m = labelOrUrl.match(/(2160|1440|1080|720|480|360)p?/i);
        if (m)
            return m[1] + "p";
        if (/4k|uhd/i.test(labelOrUrl))
            return "2160p";
        if (/fhd/i.test(labelOrUrl))
            return "1080p";
        if (/hd/i.test(labelOrUrl))
            return "720p";
        return "auto";
    }
    static inferVideoType(url) {
        // Seanime's VideoSourceType is "mp4" | "m3u8" | "unknown" — there is no "dash".
        if (/\.m3u8(\?|$)/i.test(url) || url.includes("hls"))
            return "m3u8";
        if (/\.mp4(\?|$)/i.test(url))
            return "mp4";
        return "unknown";
    }
}
// AniList-driven matching for converted Seanime providers.
//
// Seanime is an AniList client. Before it calls a provider it resolves the media and builds
// the `Media` object declared in Seanime's own onlinestream-provider.d.ts:
//
//   { id, idMal?, status?, format?, englishTitle?, romajiTitle?, episodeCount?,
//     absoluteSeasonOffset?, synonyms: string[], isAdult, startDate?: { year, month?, day? } }
//
// and then calls search() once per title from GetAllTitles() (romaji, english, synonyms),
// passing that title as `query` and the release year as `year`.
//
// So a converted Cloudstream provider must read *that* shape. Searching by `opts.query`
// alone picks whatever the site's own ranking returns — frequently the wrong season, the
// wrong adaptation, or a special. This resolver makes the AniList metadata the source of
// truth: query by the AniList titles, then rank the site's results against the same titles.
class AniListResolver {
    /** Lowercase, de-accent, drop bracketed qualifiers, collapse punctuation. */
    static normalize(value) {
        if (!value)
            return "";
        let s = String(value).toLowerCase();
        if (typeof s.normalize === "function") {
            s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        }
        // (Dub), [1080p], {TV} and similar qualifiers differ per site; drop them entirely
        s = s.replace(/[([{][^)\]}]*[)\]}]/g, " ");
        s = s.replace(/[^a-z0-9]+/g, " ");
        return s.trim();
    }
    /** Removes release noise that sites add but AniList titles never contain. */
    static stripNoise(value) {
        let s = AniListResolver.normalize(value);
        s = s.replace(/\b(season|s)\s*\d+\b/g, " ");
        s = s.replace(/\b(part|cour)\s*\d+\b/g, " ");
        s = s.replace(/\b(sub|subbed|dub|dubbed|eng|english|jpn|japanese|raw)\b/g, " ");
        s = s.replace(/\b(tv|series|movie|ova|ona|special)\b/g, " ");
        s = s.replace(/\s+/g, " ").trim();
        return s;
    }
    /** Which season/part a title claims. 1 when the title says nothing. */
    static seasonOf(value) {
        const s = AniListResolver.normalize(value);
        const numbered = s.match(/\b(?:season|part|cour|s)\s*(\d{1,2})\b/);
        if (numbered)
            return parseInt(numbered[1], 10);
        const roman = s.match(/\b(ii|iii|iv|v)\b/);
        if (roman) {
            const map = { ii: 2, iii: 3, iv: 4, v: 5 };
            return map[roman[1]] || 1;
        }
        return 1;
    }
    /** Dice coefficient over word tokens, with exact/containment shortcuts. */
    static similarity(a, b) {
        if (!a || !b)
            return 0;
        if (a === b)
            return 1;
        if (a.length >= 4 && b.length >= 4 && (a.indexOf(b) !== -1 || b.indexOf(a) !== -1)) {
            return 0.9;
        }
        const ta = a.split(" ").filter((t) => t.length > 0);
        const tb = b.split(" ").filter((t) => t.length > 0);
        if (ta.length === 0 || tb.length === 0)
            return 0;
        const pool = tb.slice();
        let hits = 0;
        for (const token of ta) {
            const idx = pool.indexOf(token);
            if (idx !== -1) {
                hits += 1;
                pool.splice(idx, 1);
            }
        }
        return (2 * hits) / (ta.length + tb.length);
    }
    /**
     * Every title AniList knows for this media, in Seanime's GetAllTitles() order:
     * romaji, english, then synonyms. De-duplicated case-insensitively.
     */
    static titles(media, fallback) {
        const out = [];
        const push = (value) => {
            if (value && String(value).trim().length > 0)
                out.push(String(value).trim());
        };
        if (media) {
            push(media.romajiTitle);
            push(media.englishTitle);
            if (media.synonyms && media.synonyms.length) {
                for (const synonym of media.synonyms)
                    push(synonym);
            }
        }
        push(fallback);
        const seen = new Set();
        const unique = [];
        for (const title of out) {
            const key = title.toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                unique.push(title);
            }
        }
        return unique;
    }
    /** 0..1 confidence that `resultTitle` is the AniList media. */
    static score(resultTitle, media, year) {
        const target = AniListResolver.stripNoise(resultTitle);
        if (!target)
            return 0;
        let best = 0;
        const candidates = AniListResolver.titles(media, "");
        for (const candidate of candidates) {
            const plain = AniListResolver.similarity(target, AniListResolver.normalize(candidate));
            const stripped = AniListResolver.similarity(target, AniListResolver.stripNoise(candidate));
            const value = plain > stripped ? plain : stripped;
            if (value > best)
                best = value;
        }
        // Season disambiguation: "Season 2" must not resolve to the season 1 page, which is
        // the single most common wrong match for AniList-driven providers.
        const primary = AniListResolver.titles(media, "")[0] || "";
        const mediaSeason = AniListResolver.seasonOf(primary);
        const resultSeason = AniListResolver.seasonOf(resultTitle);
        if (mediaSeason !== resultSeason) {
            best -= 0.2;
        }
        else if (mediaSeason > 1) {
            best += 0.1;
        }
        // A year printed in the result title is strong evidence when it matches AniList.
        if (year && year > 0) {
            const match = String(resultTitle).match(/\b(19|20)\d{2}\b/);
            if (match) {
                best += String(year) === match[0] ? 0.1 : -0.05;
            }
        }
        // Movie/series hints only break ties; they never rescue a bad title match.
        if (media && media.format) {
            const format = String(media.format).toUpperCase();
            const looksMovie = /\b(movie|film)\b/i.test(resultTitle);
            if (format === "MOVIE" && looksMovie)
                best += 0.05;
            if (format !== "MOVIE" && looksMovie && best > 0)
                best -= 0.05;
        }
        return best;
    }
    /** Stable sort by AniList confidence, preserving site order for equal scores. */
    static rank(items, titleOf, media, year) {
        const scored = items.map((item, index) => ({
            item,
            index,
            score: AniListResolver.score(titleOf(item), media, year),
        }));
        scored.sort((a, b) => (b.score - a.score) || (a.index - b.index));
        return scored.map((entry) => entry.item);
    }
    /**
     * Query strings to try, best first. Seanime's own title for this call wins because that
     * is the one the app selected; the remaining AniList titles are fallbacks for sites that
     * index a different language.
     */
    static queries(media, fallback, limit = 3) {
        const ordered = [];
        const seen = new Set();
        const add = (value) => {
            if (!value)
                return;
            const trimmed = String(value).trim();
            const key = trimmed.toLowerCase();
            if (trimmed && !seen.has(key)) {
                seen.add(key);
                ordered.push(trimmed);
            }
        };
        add(fallback);
        for (const title of AniListResolver.titles(media, ""))
            add(title);
        return ordered.slice(0, limit);
    }
    /** Release year: Seanime passes it at the top level, with startDate as the fallback. */
    static yearOf(opts) {
        if (opts && typeof opts.year === "number" && opts.year > 0)
            return opts.year;
        const media = opts && opts.media;
        if (media && media.startDate && typeof media.startDate.year === "number")
            return media.startDate.year;
        return undefined;
    }
}
class ExtractorDispatcher {
    static async resolve(embedUrl, referer, depth = 0) {
        if (!embedUrl || depth > ExtractorDispatcher.MAX_DEPTH) {
            return { videoSources: [], headers: { Referer: referer } };
        }
        const headers = {
            "Referer": referer,
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        };
        // 1. Direct stream link check (.m3u8 / .mp4 / .mpd)
        if (/\.(m3u8|mp4|mpd)(\?|$)/i.test(embedUrl)) {
            return {
                headers,
                videoSources: [{
                        url: embedUrl,
                        type: CsCompat.inferVideoType(embedUrl),
                        quality: CsCompat.inferQuality(embedUrl),
                        subtitles: []
                    }]
            };
        }
        const res = await fetch(embedUrl, { headers });
        if (!res || res.status >= 400) {
            return { videoSources: [], headers };
        }
        let body = await res.text();
        // 2. Unpack p,a,c,k,e,r obfuscated scripts if present
        if (body.indexOf("function(p,a,c,k,e") !== -1) {
            const unpacked = CsCompat.unpackJs(body);
            if (unpacked !== body) {
                body = unpacked;
            }
        }
        const subtitles = [];
        const subRegex = /["']?file["']?\s*:\s*["'](https?:\/\/[^"']+\.(?:vtt|srt|ass))["'](?:[^}]*?["']?label["']?\s*:\s*["']([^"']+)["'])?/gi;
        let subMatch;
        let subIdx = 0;
        while ((subMatch = subRegex.exec(body)) !== null) {
            subtitles.push({
                id: "sub-" + (subIdx++),
                url: subMatch[1],
                language: subMatch[2] || "English",
                isDefault: subIdx === 1
            });
        }
        const sources = [];
        const seenUrls = new Set();
        // 3. Extract HLS (.m3u8) and MP4 links from player configuration or JSON payloads
        const mediaRegex = /(https?:\/\/[^"'\s<>]+?\.(?:m3u8|mp4)(?:\?[^"'\s<>]*)?)/gi;
        let m;
        while ((m = mediaRegex.exec(body)) !== null) {
            const cleanUrl = m[1].replace(/\\\//g, "/");
            if (!seenUrls.has(cleanUrl)) {
                seenUrls.add(cleanUrl);
                sources.push({
                    url: cleanUrl,
                    type: CsCompat.inferVideoType(cleanUrl),
                    quality: CsCompat.inferQuality(cleanUrl),
                    subtitles
                });
            }
        }
        // 4. StreamTape custom token reconstruction
        if (sources.length === 0 && /streamtape\./i.test(embedUrl)) {
            const stMatch = body.match(/getElementById\(['"]robotlink['"]\)\.innerHTML\s*=\s*['"]([^'"]+)['"]\s*\+\s*\(['"]([^'"]+)['"]\)\.substring\((\d+)\)/i);
            if (stMatch) {
                const streamUrl = "https:" + stMatch[1] + stMatch[2].substring(parseInt(stMatch[3], 10));
                sources.push({
                    url: streamUrl,
                    type: "mp4",
                    quality: "720p",
                    subtitles
                });
            }
        }
        // 5. Recursive nested iframe resolution
        if (sources.length === 0 && depth < ExtractorDispatcher.MAX_DEPTH) {
            const $ = LoadDoc(body);
            const nestedIframe = $("iframe[src]").first().attr("src");
            if (nestedIframe) {
                const nextUrl = CsCompat.fixUrl(nestedIframe, embedUrl);
                if (nextUrl !== embedUrl) {
                    return await ExtractorDispatcher.resolve(nextUrl, embedUrl, depth + 1);
                }
            }
        }
        return { videoSources: sources, headers };
    }
}
ExtractorDispatcher.MAX_DEPTH = 3;

function witB64Text(value) {
    try { return CryptoJS.enc.Base64.parse(String(value || "")).toString(CryptoJS.enc.Utf8); } catch (_) { return ""; }
}
function witB64Hex(value) {
    try { return CryptoJS.enc.Base64.parse(String(value || "")).toString(CryptoJS.enc.Hex); } catch (_) { return ""; }
}
function witHexText(hex) {
    try { return CryptoJS.enc.Hex.parse(hex).toString(CryptoJS.enc.Utf8); } catch (_) { return ""; }
}
function witDecodeEpisodes(html, baseUrl) {
    const m = html.match(/var\s+processedEpisodeData\s*=\s*['"]([^'"]+)['"]/i);
    if (m) {
        const parts = m[1].split(".");
        if (parts.length === 2) {
            const data = witB64Text(parts[0]), key = witB64Text(parts[1]);
            if (data && key) {
                let json = "";
                for (let i = 0; i < data.length; i++) json += String.fromCharCode(data.charCodeAt(i) ^ key.charCodeAt(i % key.length));
                try {
                    const arr = JSON.parse(json);
                    if (Array.isArray(arr)) return arr.map((ep, i) => {
                        const url = CsCompat.fixUrl(ep.url || ep.link || "", baseUrl);
                        const n = parseFloat(ep.number || ep.episode || (i + 1)) || i + 1;
                        return url ? { id: url, url, number: n, title: String(ep.title || ("الحلقة " + n)) } : null;
                    }).filter(Boolean);
                } catch (_) {}
            }
        }
    }
    const $ = LoadDoc(html), out = [];
    $("div.episodes-card-container a, div.DivEpisodesContainer a").each((i, el) => {
        const href = el.attr("href") || "";
        if (!href) return;
        const url = CsCompat.fixUrl(href, baseUrl), title = (el.text() || el.attr("title") || "").trim();
        const n = title.match(/(\d+(?:\.\d+)?)/);
        out.push({ id: url, url, number: n ? parseFloat(n[1]) : i + 1, title: title || ("الحلقة " + (i + 1)) });
    });
    const seen = new Set();
    return out.filter(ep => !seen.has(ep.url) && seen.add(ep.url)).sort((a,b) => a.number-b.number);
}
function witLookup(reg, id) {
    if (!reg || typeof reg !== "object") return null;
    return Array.isArray(reg) ? (reg[parseInt(id, 10)] || null) : (reg[id] || reg[String(parseInt(id, 10))] || null);
}
function witDecodeResource(resource, offset) {
    let raw = typeof resource === "string" ? resource : (resource && (resource.r || resource.resource || resource.data)) || "";
    if (!raw) return "";
    const hex = witB64Hex(String(raw).split("").reverse().join(""));
    if (!hex) return "";
    const cut = Math.max(0, Math.min(hex.length, (parseInt(offset, 10) || 0) * 2));
    return witHexText(cut ? hex.slice(0, hex.length - cut) : hex).replace(/\0/g, "").trim();
}
function witOffset(config) {
    try {
        const idx = parseInt(witB64Text(config && config.k), 10);
        return config && Array.isArray(config.d) && !isNaN(idx) ? (parseInt(config.d[idx], 10) || 0) : 0;
    } catch (_) { return 0; }
}

function witCleanBase64(value) {
    return String(value || "").replace(/[^A-Za-z0-9+/=]/g, "");
}
function witHexUtf8(hex) {
    try { return CryptoJS.enc.Hex.parse(hex).toString(CryptoJS.enc.Utf8); } catch (_) { return ""; }
}
function witXorHexUtf8(hex, secretHex) {
    if (!hex || !secretHex) return "";
    const input = hex.replace(/[^0-9a-f]/gi, "");
    const key = secretHex.replace(/[^0-9a-f]/gi, "");
    if (!input || !key || input.length % 2) return "";
    let out = "";
    const count = input.length / 2, keyCount = Math.floor(key.length / 2);
    if (!keyCount) return "";
    for (let i = 0; i < count; i++) {
        const a = parseInt(input.slice(i * 2, i * 2 + 2), 16);
        const b = parseInt(key.slice((i % keyCount) * 2, (i % keyCount) * 2 + 2), 16);
        out += (a ^ b).toString(16).padStart(2, "0");
    }
    return witHexUtf8(out);
}
function witParsePx9(html) {
    const mr = /var\s+_m\s*=\s*\{\s*["']r["']\s*:\s*["']([^"']+)["']/.exec(html);
    const xList = [];
    const xBody = /var\s+_x\s*=\s*\[(.*?)\]\s*;/s.exec(html);
    if (xBody) {
        const re = /["']([^"']*)["']/g;
        let m;
        while ((m = re.exec(xBody[1])) !== null) xList.push(m[1] || "");
    }
    const pMap = {};
    const pRe = /var\s+(_p\d+)\s*=\s*\[(.*?)\]\s*;/gs;
    let p;
    while ((p = pRe.exec(html)) !== null) {
        const items = [], re = /["']([^"']*)["']/g;
        let q;
        while ((q = re.exec(p[2])) !== null) items.push(q[1] || "");
        pMap[p[1]] = items;
    }
    return { secret: mr ? witB64Hex(mr[1]) : "", xList, pMap };
}
function witDecryptPx9(parsed) {
    if (!parsed || !parsed.secret) return [];
    const out = [], count = Math.max(parsed.xList.length, Object.keys(parsed.pMap).length);
    for (let i = 0; i < count; i++) {
        const chunks = parsed.pMap["_p" + i];
        if (!chunks || !chunks.length) continue;
        let sequence = null;
        if (i < parsed.xList.length) {
            const seqText = witXorHexUtf8(parsed.xList[i], parsed.secret);
            try {
                const value = JSON.parse(seqText);
                if (Array.isArray(value) && value.every(n => typeof n === "number")) sequence = value;
            } catch (_) {}
        }
        const decoded = chunks.map(chunk => witXorHexUtf8(chunk, parsed.secret));
        let joined;
        if (sequence && sequence.length === decoded.length) {
            const placed = new Array(decoded.length).fill("");
            decoded.forEach((value, index) => {
                const pos = sequence[index];
                if (Number.isInteger(pos) && pos >= 0 && pos < placed.length) placed[pos] = value;
                else {
                    const free = placed.indexOf("");
                    if (free >= 0) placed[free] = value;
                }
            });
            joined = placed.join("");
        } else joined = decoded.join("");
        joined = joined.replace(/\0/g, "").trim();
        if (joined) out.push(joined);
    }
    return out;
}
async function witDecodeYonaplay(url, referer) {
    try {
        const res = await fetch(url, { headers: {
            "Referer": referer || url,
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            "Accept-Language": "ar,en-US;q=0.9"
        }});
        const html = await res.text();
        if (res.status >= 400 || /just a moment|checking your browser|cf-chl-/i.test(html)) return [];
        const out = [], re = /go_to_player\(['"]([^'"]+)['"]\)[\s\S]*?<span>([^<]+)<\/span>/g;
        let m;
        while ((m = re.exec(html)) !== null) {
            let encoded = witCleanBase64(m[1]);
            while (encoded.length % 4) encoded += "=";
            const decoded = witB64Text(encoded).trim();
            if (decoded && /^https?:\/\//i.test(decoded)) out.push(decoded);
        }
        return out;
    } catch (_) { return []; }
}

class Provider {
    constructor() {
        this.mainUrl = "https://witanime.you";
        this.mirrorDomains = ["https://witanime.you", "https://witanime.pics"];
        this.defaultHeaders = {
            "Referer": "https://witanime.you/",
            "User-Agent": "Mozilla/5.0 (Linux; Android 10; SM-G975F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
            "Accept-Language": "ar,en-US;q=0.9"
        };
    }
    getEpisodeServers() {
        return this.getSettings().episodeServers;
    }
    getSettings() {
        return {
            episodeServers: ["default"],
            supportsDub: true,
        };
    }
    async searchSite(query) {
        const path = "/?search_param=animes&s=" + encodeURIComponent(String(query || "").trim());
        const result = await CsCompat.fetchWithMirrorFallback(path, this.mirrorDomains, { headers: this.defaultHeaders });
        const html = result.text, base = result.url || this.mainUrl;
        if (/cf-browser-verification|cf-chl-|just a moment|checking your browser|verify you are human/i.test(html)) throw new Error("WitAnime Cloudflare challenge blocked the request.");
        const $ = LoadDoc(html), results = [], seen = new Set();
        $("div.anime-list-content div.anime-card-container, div.anime-card-container").each((_, el) => {
            const posterLink = el.find("div.anime-card-poster a").first();
            const titleLink = el.find("div.anime-card-title h3 a").first();
            const fallbackLink = el.find(".anime-card-title a, a.overlay").first();
            const href = posterLink.attr("href") || titleLink.attr("href") || fallbackLink.attr("href") || "";
            const title = (titleLink.text() || fallbackLink.text() || posterLink.attr("title") || "").trim();
            if (!title || !href) return;
            const url = CsCompat.fixUrl(href, base);
            if (seen.has(url)) return;
            seen.add(url);
            results.push({ id: url, title, url, subOrDub: /\b(dub|dubbed)\b/i.test(title) ? "dub" : "sub" });
        });
        return results;
    }
    async search(opts) {
        // AniList is the source of truth: Seanime passes the AniList media object, so the
        // provider searches by the AniList titles and then ranks what the site returned
        // against the same metadata. This is what keeps season 2 from resolving to season 1.
        const media = opts.media;
        const fallbackQuery = (opts.query || "").trim();
        const candidates = AniListResolver.queries(media, fallbackQuery, 3);
        let results = [];
        for (const candidate of candidates) {
            results = await this.searchSite(candidate);
            if (results.length > 0)
                break;
        }
        if (results.length === 0 && fallbackQuery && candidates.indexOf(fallbackQuery) === -1) {
            results = await this.searchSite(fallbackQuery);
        }
        // Seanime passes the release year at the top level of SearchOptions.
        const year = AniListResolver.yearOf(opts);
        results = AniListResolver.rank(results, (r) => r.title, media, year);
        if (opts.dub) {
            const dubs = results.filter((r) => r.subOrDub === "dub");
            if (dubs.length > 0) {
                results = dubs.concat(results.filter((r) => r.subOrDub !== "dub"));
            }
        }
        return results;
    }
    async findEpisodes(id) {
        const target = CsCompat.fixUrl(id, this.mainUrl);
        const result = await CsCompat.fetchWithMirrorFallback(target, this.mirrorDomains, { headers: this.defaultHeaders });
        if (/cf-browser-verification|just a moment|checking your browser/i.test(result.text)) throw new Error("WitAnime Cloudflare challenge blocked the episode list.");
        const episodes = witDecodeEpisodes(result.text, result.url || target);
        if (!episodes.length) throw new Error("WitAnime page loaded, but no episode data was found.");
        return episodes;
    }
    async findEpisodeServer(episode, server) {
        const epUrl = CsCompat.fixUrl(episode.url || episode.id, this.mainUrl);
        const result = await CsCompat.fetchWithMirrorFallback(epUrl, this.mirrorDomains, { headers: Object.assign({}, this.defaultHeaders, { "Referer": epUrl }) });
        const html = result.text;
        if (/cf-browser-verification|cf-chl-|just a moment|checking your browser|verify you are human/i.test(html)) throw new Error("WitAnime Cloudflare challenge blocked episode servers.");
        const zt = html.match(/var\s+_zT\s*=\s*["']([^"']+)["']/i), zv = html.match(/var\s+_zV\s*=\s*["']([^"']+)["']/i);
        let registry = null, configs = null;
        try { registry = JSON.parse(witB64Text(zt && zt[1])); } catch (_) {}
        try { configs = JSON.parse(witB64Text(zv && zv[1])); } catch (_) {}
        const mParts = [1, 2, 3, 4].map(n => {
            const match = html.match(new RegExp("_m" + n + "\\s*=\\s*(['\"])(.*?)\\1"));
            return match ? match[2] : "";
        });
        const frameworkHash = mParts.every(Boolean) ? mParts.join("") : "9933bd27-92ea-4ee9-807d-e612029d6318";
        const links = [], seen = new Set();
        const addLink = link => {
            if (!link || !/^https?:\/\//i.test(link) || seen.has(link)) return;
            seen.add(link);
            if (link.includes("yonaplay.net/embed.php") && !link.includes("apiKey=")) link += (link.includes("?") ? "&" : "?") + "apiKey=" + frameworkHash;
            links.push(link);
        };
        const $ = LoadDoc(html);
        $("a.server-link, ul#episode-servers li a[data-url]").each((_, el) => {
            const sid = el.attr("data-server-id") || "";
            const dataUrl = el.attr("data-url") || "";
            let link = sid && registry ? witDecodeResource(witLookup(registry, sid), witOffset(witLookup(configs, sid))) : "";
            if (!link && /^https?:\/\//i.test(dataUrl)) link = dataUrl;
            if (!link && dataUrl) {
                const decoded = witB64Text(dataUrl);
                if (/^https?:\/\//i.test(decoded)) link = decoded;
            }
            if (!link) {
                const href = el.attr("href") || "";
                if (/^https?:\/\//i.test(href)) link = href;
            }
            addLink(link);
        });
        const px9 = witParsePx9(html);
        for (const decrypted of witDecryptPx9(px9)) {
            const index = decrypted.indexOf("http");
            const link = (index >= 0 ? decrypted.slice(index) : decrypted).replace(/\0/g, "").trim();
            addLink(link);
        }

        const videoSources = [];
        let headers = Object.assign({}, this.defaultHeaders, { "Referer": epUrl });
        const visited = new Set();
        const extractLink = async link => {
            if (!link || visited.has(link) || link.includes("mega.nz")) return;
            visited.add(link);
            if (link.includes("yonaplay.net")) {
                const decodedLinks = await witDecodeYonaplay(link, epUrl);
                if (decodedLinks.length) {
                    for (const decoded of decodedLinks) await extractLink(decoded);
                    return;
                }
            }
            try {
                const extracted = await ExtractorDispatcher.resolve(link, epUrl, 0);
                if (extracted.videoSources && extracted.videoSources.length) {
                    videoSources.push(...extracted.videoSources);
                    headers = Object.assign(headers, extracted.headers || {});
                }
            } catch (e) {
                console.error("WitAnime extraction failed for " + link + ": " + String(e));
            }
        };
        for (const link of links) await extractLink(link);
        if (!videoSources.length) throw new Error("WitAnime episode page loaded, but no playable stream was extracted. Check the server links or host extractor.");
        return { server: server || "default", headers, videoSources };
    }
}
