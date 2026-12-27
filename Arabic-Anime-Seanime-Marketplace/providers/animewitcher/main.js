/// <reference path="../../../seanime/types/seanime-env.d.ts" />
// ============================================================================
// AUTO-GENERATED SEANIME EXTENSION FROM CLOUDSTREAM (.cs3)
// Plugin ID: Animewitcher
// Original Class: animewitcherPlugin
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
                if (res.status < 500 && !text.includes("cf-browser-verification")) {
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
class Provider {
    constructor() {
        this.mainUrl = "https://animewitcher.com";
        this.firebaseApiKey = "AIzaSyAcbWRwfFNnCpoydDXlEALWnM_TYVcJOMU";
        this.firebaseProject = "animewitcher-1c66d";
        this.algoliaAppId = "D8LH9I7ZL7";
        this.algoliaApiKey = "b56c01ef52540ef334bcdbaa00ded9e4";
        this.wordCache = {};
        this.defaultHeaders = { "User-Agent": "Mozilla/5.0", "Content-Type": "application/json" };
    }
    getSettings() {
        return { episodeServers: ["default", "PD", "MF", "ST", "MG", "BU", "KF", "VT"], supportsDub: true };
    }
    getEpisodeServers() { return this.getSettings().episodeServers; }
    firestoreUrl(path) {
        return "https://firestore.googleapis.com/v1/projects/" + this.firebaseProject +
            "/databases/(default)/documents/" + path + "?key=" + this.firebaseApiKey;
    }
    async getJson(url, options) {
        const res = await fetch(url, options || { headers: this.defaultHeaders });
        const body = await res.text();
        if (!res || res.status < 200 || res.status >= 300) {
            throw new Error("HTTP " + (res ? res.status : "no response") + " for " + url + ": " + body.slice(0, 180));
        }
        try { return JSON.parse(body); } catch (e) { throw new Error("Invalid JSON from " + url); }
    }
    async refreshAlgoliaKeys() {
        try {
            const doc = await this.getJson(this.firestoreUrl("Settings/constants"));
            const fields = doc.fields || {};
            const search = fields.search_settings && fields.search_settings.mapValue && fields.search_settings.mapValue.fields || {};
            this.algoliaAppId = (search.app_id_v3 && search.app_id_v3.stringValue) ||
                (search.app_id && search.app_id.stringValue) ||
                (search.app_id_v2 && search.app_id_v2.stringValue) || this.algoliaAppId;
            this.algoliaApiKey = (search.api_key && search.api_key.stringValue) || this.algoliaApiKey;
        } catch (e) { console.warn("[AnimeWitcher] Algolia key refresh failed: " + String(e)); }
    }
    async algoliaQuery(index, params, retries) {
        if (retries === undefined) retries = 1;
        const url = "https://" + this.algoliaAppId + "-dsn.algolia.net/1/indexes/" + index + "/query";
        const res = await fetch(url, {
            method: "POST",
            headers: {
                "X-Algolia-Application-Id": this.algoliaAppId,
                "X-Algolia-API-Key": this.algoliaApiKey,
                "User-Agent": "Algolia for Android (3.27.0); Android (16)",
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ params: params })
        });
        const body = await res.text();
        if (res.status !== 200) {
            if (retries > 0) {
                await this.refreshAlgoliaKeys();
                return this.algoliaQuery(index, params, retries - 1);
            }
            throw new Error("Algolia " + index + " returned HTTP " + res.status + ": " + body.slice(0, 200));
        }
        const json = JSON.parse(body);
        return json.hits || [];
    }
    hitToResult(hit, recent) {
        // The "series" Algolia index is keyed by objectID. The "recent" index
        // may instead expose anime_id, matching the original CloudStream provider.
        const animeId = recent ? (hit.anime_id || hit.objectID) : (hit.objectID || hit.anime_id);
        if (!animeId || !hit.name) return null;
        const payload = encodeURIComponent(JSON.stringify(hit));
        const url = this.mainUrl + "/watch/" + encodeURIComponent(animeId) + "?data=" + payload;
        const isDub = /\b(dub|dubbed|مدبلج)\b/i.test(hit.name);
        return { id: url, title: hit.name, url: url, subOrDub: isDub ? "dub" : "sub" };
    }
    async searchSite(query) {
        // Keep the same fields requested by AnimeWitcher's original app.
        const attributes = encodeURIComponent(JSON.stringify([
            "objectID", "name", "poster_uri", "type", "details", "tags", "story",
            "english_title", "poster", "rating", "dubbed", "path"
        ]));
        const params = "attributesToRetrieve=" + attributes +
            "&hitsPerPage=50&page=0&query=" + encodeURIComponent(query || "");
        const hits = await this.algoliaQuery("series", params);
        return hits.map(h => this.hitToResult(h, false)).filter(Boolean);
    }
    async search(opts) {
        const media = opts && opts.media;
        const fallback = String((opts && opts.query) || "").trim();
        const queries = AniListResolver.queries(media, fallback, 3);
        let results = [];
        for (const q of queries) {
            results = await this.searchSite(q);
            if (results.length) break;
        }
        if (!results.length && fallback && queries.indexOf(fallback) < 0) results = await this.searchSite(fallback);
        results = AniListResolver.rank(results, r => r.title, media, AniListResolver.yearOf(opts));
        if (opts && opts.dub) {
            const dubs = results.filter(r => r.subOrDub === "dub");
            if (dubs.length) results = dubs.concat(results.filter(r => r.subOrDub !== "dub"));
        }
        return results;
    }
    async getMainPage(page) {
        const attributes = encodeURIComponent(JSON.stringify([
            "name", "date", "doc_ref", "episode_id", "anime_id", "episode_name",
            "title", "poster_uri", "poster_url_aniList", "type", "tags", "thumb_uri",
            "comments_closed", "filler", "note", "path", "objectID"
        ]));
        const params = "attributesToRetrieve=" + attributes +
            "&hitsPerPage=30&page=" + Math.max(0, (page || 1) - 1) + "&query=";
        const hits = await this.algoliaQuery("recent", params);
        return hits.map(h => this.hitToResult(h, true)).filter(Boolean);
    }
    animeObjectIdFrom(value) {
        const raw = String(value || "");
        // Seanime passes SearchResult.id here; our result id is /watch/{objectID}.
        const marker = raw.indexOf("data=");
        if (marker >= 0) {
            const encoded = raw.slice(marker + 5).split("&")[0];
            try {
                const hit = JSON.parse(decodeURIComponent(encoded));
                if (hit && (hit.objectID || hit.anime_id)) {
                    return String(hit.objectID || hit.anime_id);
                }
            } catch (e) {
                console.warn("[AnimeWitcher] Could not decode search result payload: " + String(e));
            }
        }
        const match = raw.match(/\/watch\/([^?/#]+)/i);
        if (match) {
            try { return decodeURIComponent(match[1]); }
            catch (e) { return match[1]; }
        }
        const clean = raw.split("?")[0].replace(/\/+$/, "");
        const tail = clean.substring(clean.lastIndexOf("/") + 1);
        try { return decodeURIComponent(tail); }
        catch (e) { return tail; }
    }
    async getAnimeObjectById(objectId) {
        // This is the explicit lookup performed by the original CloudStream
        // provider before it reads doc_ref/path from the full series record.
        const escapedId = String(objectId).replace(/"/g, '\\"');
        const hits = await this.algoliaQuery("series", 'filters=objectID:"' + escapedId + '"');
        if (hits && hits.length) return hits[0];
        throw new Error("[AnimeWitcher] Algolia returned no series object for objectID: " + objectId);
    }
    animeFirestorePath(anime) {
        const fallbackId = String((anime && (anime.objectID || anime.anime_id)) || "");
        const docRef = String((anime && (anime.doc_ref || anime.path)) || ("anime_list/" + fallbackId));
        const prefix = "anime_list/";
        const at = docRef.indexOf(prefix);
        const cleanPath = (at >= 0 ? docRef.slice(at + prefix.length) : docRef).replace(/^\/+/, "");
        if (!cleanPath) throw new Error("[AnimeWitcher] Algolia series object has no doc_ref/path.");
        return cleanPath;
    }
    fsString(v) { return v && typeof v.stringValue === "string" ? v.stringValue : ""; }
    fsNumber(v, fallback) {
        if (v && v.integerValue !== undefined) {
            const integer = parseInt(v.integerValue, 10);
            if (!Number.isNaN(integer)) return integer;
        }
        const n = parseInt(v && v.stringValue || "", 10);
        return Number.isNaN(n) ? fallback : n;
    }
    async findEpisodes(id) {
        const objectId = this.animeObjectIdFrom(id);
        if (!objectId) throw new Error("[AnimeWitcher] Missing Algolia objectID: " + id);
        console.log("[AnimeWitcher] findEpisodes objectID=" + objectId);

        // Mirror the original provider's load(): fetch the full Algolia object
        // by objectID, then derive the Firestore path from doc_ref/path.
        const anime = await this.getAnimeObjectById(objectId);
        const animePath = this.animeFirestorePath(anime);
        const path = "anime_list/" + encodeURIComponent(animePath) + "/episodes_summery/summery";
        console.log("[AnimeWitcher] Firestore episode path=" + path);
        const doc = await this.getJson(this.firestoreUrl(path));
        const values = doc.fields && doc.fields.episodes && doc.fields.episodes.arrayValue &&
            doc.fields.episodes.arrayValue.values || [];
        const episodes = values.map((v, i) => {
            const f = v.mapValue && v.mapValue.fields || {};
            const docId = this.fsString(f.doc_id);
            if (!docId) return null;
            const translated = f.title_translated && f.title_translated.mapValue &&
                f.title_translated.mapValue.fields && f.title_translated.mapValue.fields.ar;
            const title = this.fsString(translated) || this.fsString(f.name) || ("الحلقة " + docId);
            const number = this.fsNumber(f.number, i + 1);
            const data = animePath + "|" + docId;
            return { id: data, number: number, url: data, title: title };
        }).filter(Boolean);
        episodes.sort((a, b) => a.number - b.number);
        console.log("[AnimeWitcher] Firestore returned episodes=" + episodes.length);
        if (!episodes.length) throw new Error("[AnimeWitcher] Firestore returned no episodes for " + animePath);
        return episodes;
    }
    async fsGet(path) { return await this.getJson(this.firestoreUrl(path)); }
    async fetchServers(animeId, episodeId) {
        const base = "anime_list/" + encodeURIComponent(animeId) + "/episodes/" + encodeURIComponent(episodeId);
        const paths = [base + "/servers2/all_servers", base + "/servers"];
        for (let i = 0; i < paths.length; i++) {
            try {
                const doc = await this.fsGet(paths[i]);
                const values = doc.fields && doc.fields.servers && doc.fields.servers.arrayValue &&
                    doc.fields.servers.arrayValue.values || [];
                const servers = values.map(v => {
                    const f = v.mapValue && v.mapValue.fields || {};
                    return {
                        name: this.fsString(f.name),
                        quality: this.fsString(f.quality),
                        link: this.fsString(f.link),
                        originalLink: this.fsString(f.original_link),
                        openBrowser: !!(f.open_browser && f.open_browser.booleanValue)
                    };
                }).filter(s => s.name && (s.link || s.originalLink));
                if (servers.length) return servers;
            } catch (e) {
                console.warn("[AnimeWitcher] server path failed " + paths[i] + ": " + String(e));
            }
            if (i === 1) {
                try {
                    const res = await fetch(this.firestoreUrl(base + "/servers"));
                    const json = await res.json();
                    const docs = json.documents || [];
                    const servers = docs.map(d => {
                        const f = d.fields || {};
                        return {
                            name: this.fsString(f.name), quality: this.fsString(f.quality),
                            link: this.fsString(f.link), originalLink: this.fsString(f.original_link),
                            openBrowser: !!(f.open_browser && f.open_browser.booleanValue),
                            visible: !(f.visible && f.visible.booleanValue === false)
                        };
                    }).filter(s => s.name && (s.link || s.originalLink) && s.visible !== false);
                    if (servers.length) return servers;
                } catch (e) { console.warn("[AnimeWitcher] fallback server collection failed: " + String(e)); }
            }
        }
        return [];
    }
    async serverWords(name) {
        const key = String(name || "").toUpperCase();
        if (this.wordCache[key]) return this.wordCache[key];
        const words = {};
        try {
            const doc = await this.fsGet("Settings/servers/servers/" + encodeURIComponent(name));
            const fields = doc.fields || {};
            Object.keys(fields).forEach(k => { if (fields[k] && fields[k].stringValue) words[k] = fields[k].stringValue; });
        } catch (e) {}
        this.wordCache[key] = words;
        return words;
    }
    between(s, a, b) {
        if (!a || !b) return "";
        const i = s.indexOf(a);
        if (i < 0) return "";
        const j = s.indexOf(b, i + a.length);
        return j < 0 ? "" : s.slice(i + a.length, j);
    }
    async fetchText(url) {
        const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
        if (!res || res.status >= 400) throw new Error("HTTP " + (res ? res.status : "no response") + " for " + url);
        return await res.text();
    }
    async resolveServer(s) {
        const name = String(s.name || "").toUpperCase();
        const link = s.link || s.originalLink || "";
        const words = await this.serverWords(s.name);
        if (["MF", "ST", "MG", "BU"].indexOf(name) >= 0) return s.link || null;
        if (name === "QI") return s.originalLink || s.link || null;
        if (name === "PD") {
            if (!link) return null;
            try {
                const html = await this.fetchText(link);
                const og = /<meta property=["']og:video["'] content=["']([^"']+)["']/i.exec(html);
                if (og) return og[1];
                const dl = /(?:href=["'])(\/u\/[A-Za-z0-9_-]+)["']/i.exec(html) ||
                    /(https?:\/\/pixeldrain\.com\/u\/[A-Za-z0-9_-]+)/i.exec(html);
                if (dl) return dl[1].startsWith("http") ? dl[1] : "https://pixeldrain.com" + dl[1];
            } catch (e) {}
            return link;
        }
        if (name === "KF" && link) {
            try {
                const html = await this.fetchText(link);
                const inner = this.between(html, words.word1, words.word2);
                if (inner) return inner.startsWith("http") ? inner : "https://" + inner;
            } catch (e) {}
            return link;
        }
        if (name === "VT" && link) {
            try {
                const html = await this.fetchText(link);
                const part1 = this.between(html, words.word1, words.word2);
                if (!part1) return null;
                const step2 = await this.fetchText("https://vidtube.one" + part1);
                const part2 = this.between(step2, words.word3, words.word4);
                return part2 ? "https://" + part2 : null;
            } catch (e) { return null; }
        }
        return link || null;
    }
    async findEpisodeServer(episode, server) {
        const data = String((episode && (episode.url || episode.id)) || "");
        const parts = data.split("|");
        if (parts.length < 2) throw new Error("[AnimeWitcher] Invalid episode data: " + data);
        const animeId = parts[0], episodeId = parts[1];
        const servers = await this.fetchServers(animeId, episodeId);
        if (!servers.length) throw new Error("[AnimeWitcher] No servers found for episode " + episodeId);
        const rank = q => { const m = String(q || "").match(/(\d{3,4})/); return m ? parseInt(m[1], 10) : 0; };
        servers.sort((a, b) => (a.name.toUpperCase() === "PD" ? -1 : b.name.toUpperCase() === "PD" ? 1 : rank(b.quality) - rank(a.quality)));
        const videoSources = [];
        let headers = { "Referer": this.mainUrl };
        for (const s of servers) {
            if (s.openBrowser) continue;
            const finalUrl = await this.resolveServer(s);
            if (!finalUrl || finalUrl.charAt(0) === "<") continue;
            if (s.name.toUpperCase() === "KF" && /\.(m3u8|mp4)(\?|$)/i.test(finalUrl)) {
                videoSources.push({ url: finalUrl, type: /\.m3u8/i.test(finalUrl) ? "m3u8" : "mp4",
                    quality: rank(s.quality) ? rank(s.quality) + "p" : "auto", subtitles: [] });
                continue;
            }
            try {
                const extracted = await ExtractorDispatcher.resolve(finalUrl, this.mainUrl, 0);
                if (extracted.videoSources && extracted.videoSources.length) {
                    videoSources.push(...extracted.videoSources);
                    headers = Object.assign(headers, extracted.headers || {});
                }
            } catch (e) {
                console.warn("[AnimeWitcher] extractor failed (" + s.name + "): " + String(e));
            }
        }
        if (!videoSources.length) throw new Error("[AnimeWitcher] Servers were found, but no playable stream could be extracted.");
        return { server: server || "default", headers: headers, videoSources: videoSources };
    }
}
