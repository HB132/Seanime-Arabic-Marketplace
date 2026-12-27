class Provider {
    constructor() {
        // This is the website supplied by the user, not the older anslayer.com app API.
        this.mainUrl = "https://animeslayer.to";
        this.userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";
        this.cardXorKey = "asxwqa147";
        this.serverXorKey = "AQWXZSCED@@POIUYTRR159";
        this.flareUrl = "https://patrimoines-en-mouvement.org/lib/flare/v3.php";
        this.flareCache = null;
        this.flareCacheAt = 0;
    }

    getSettings() {
        return { episodeServers: ["default"], supportsDub: false };
    }

    getEpisodeServers() {
        return this.getSettings().episodeServers;
    }

    headers(referer) {
        const out = {
            "User-Agent": this.userAgent,
            "Accept-Language": "ar,en;q=0.8"
        };
        if (referer) out["Referer"] = referer;
        return out;
    }

    async fetchText(url, referer) {
        const res = await fetch(url, { method: "GET", headers: this.headers(referer || this.mainUrl + "/") });
        const body = await res.text();
        if (!res || res.status < 200 || res.status >= 300) {
            throw new Error("AnimeSlayer HTTP " + (res ? res.status : "no response") + " for " + url + ": " + body.slice(0, 160));
        }
        if (/cf-chl-|Just a moment\.\.\.|Access denied|captcha/i.test(body.slice(0, 5000))) {
            throw new Error("AnimeSlayer returned an access challenge instead of page content.");
        }
        return body;
    }

    async fetchJson(url, referer) {
        const body = await this.fetchText(url, referer);
        try { return JSON.parse(body); }
        catch (e) { throw new Error("AnimeSlayer returned invalid JSON from " + url); }
    }

    formEncode(values) {
        return Object.keys(values).map(key =>
            encodeURIComponent(key) + "=" + encodeURIComponent(String(values[key] == null ? "" : values[key]))
        ).join("&");
    }

    async postForm(url, values, referer) {
        const refererValue = String(referer || this.mainUrl + "/");
        const originMatch = refererValue.match(/^(https?:\/\/[^/]+)/i);
        const origin = originMatch ? originMatch[1] : this.mainUrl;
        const res = await fetch(url, {
            method: "POST",
            headers: {
                "User-Agent": this.userAgent,
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                "Origin": origin,
                "Referer": refererValue,
                "Accept": "application/json, text/plain, */*"
            },
            body: this.formEncode(values)
        });
        const body = await res.text();
        if (!res || res.status < 200 || res.status >= 300) {
            throw new Error("AnimeSlayer POST returned HTTP " + (res ? res.status : "no response") + ": " + body.slice(0, 180));
        }
        try { return JSON.parse(body); }
        catch (e) { throw new Error("AnimeSlayer POST returned invalid JSON from " + url); }
    }

    base64Bytes(input) {
        const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        const clean = String(input || "").replace(/[^A-Za-z0-9+/=]/g, "");
        const out = [];
        let buffer = 0;
        let bits = 0;
        for (let i = 0; i < clean.length; i++) {
            const ch = clean.charAt(i);
            if (ch === "=") break;
            const value = alphabet.indexOf(ch);
            if (value < 0) continue;
            buffer = (buffer << 6) | value;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                out.push((buffer >> bits) & 255);
            }
        }
        return out;
    }

    utf8FromBytes(bytes) {
        const encoded = bytes.map(v => "%" + v.toString(16).padStart(2, "0")).join("");
        try { return decodeURIComponent(encoded); }
        catch (e) { return bytes.map(v => String.fromCharCode(v)).join(""); }
    }

    xorBase64(input, key) {
        const bytes = this.base64Bytes(input);
        if (!bytes.length || !key) return "";
        const decoded = bytes.map((value, i) => value ^ key.charCodeAt(i % key.length));
        return this.utf8FromBytes(decoded);
    }

    decodeHref(input) {
        return this.xorBase64(input, this.cardXorKey);
    }

    stripHtml(value) {
        return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    }

    decodeEntities(value) {
        return String(value || "")
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"')
            .replace(/&#0*39;/g, "'")
            .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)));
    }

    cleanTitle(value) {
        let title = this.decodeEntities(this.stripHtml(value));
        title = title.replace(/\s*[-|–—]\s*(?:انمي\s*سلاير|أنمي\s*سلاير|Anime\s*Slayer).*$/i, "");
        return title.trim();
    }

    titleUrl(value) {
        const raw = String(value || "").trim();
        if (/^https?:\/\//i.test(raw)) return raw.split("#")[0];
        if (raw.indexOf("/title/") === 0) return this.mainUrl + raw;
        return this.mainUrl + "/title/" + raw.replace(/^\/+/, "").replace(/^title\//, "");
    }

    resultFromItem(item) {
        if (!item || typeof item !== "object") return null;
        let href = String(item.href || item.url || "");
        if (!href) return null;
        href = this.fullEpisodeUrl(href, this.mainUrl + "/");
        const pathMatch = href.match(/^https?:\/\/[^/]+\/title\/([^/?#]+)\/?$/i);
        if (!pathMatch) return null;
        const slug = decodeURIComponent(pathMatch[1]);
        const title = this.cleanTitle(item.title || item.name || item.anime_name || slug.replace(/-/g, " "));
        if (!slug || !title) return null;
        return {
            id: slug,
            title: title,
            url: this.mainUrl + "/title/" + slug,
            subOrDub: "sub"
        };
    }

    parseSearchHtml(html) {
        const results = [];
        const seen = new Set();
        const re = /data-href=["']([A-Za-z0-9+/=]+)["'][\s\S]{0,1600}?<img[^>]*?src=["']([^"']+)["'][^>]*?alt=["']([^"']*)["']/gi;
        let m;
        while ((m = re.exec(html)) !== null) {
            const decoded = this.decodeHref(m[1]);
            if (!decoded || decoded.indexOf("/title/") !== 0) continue;
            const slug = decoded.slice(7).split(/[?#]/)[0];
            if (!slug || seen.has(slug)) continue;
            seen.add(slug);
            const context = html.slice(m.index, Math.min(html.length, re.lastIndex + 900));
            const titleMatch = context.match(/(?:media-card-title|item-title)[^>]*>\s*([^<]+)/i);
            const title = this.cleanTitle((titleMatch && titleMatch[1]) || m[3] || slug.replace(/-/g, " "));
            results.push({
                id: slug,
                title: title,
                url: this.mainUrl + "/title/" + slug,
                subOrDub: "sub"
            });
        }
        return results;
    }

    async search(options) {
        const query = String(options && options.query || "").trim();
        if (!query) return [];
        const apiUrl = this.mainUrl + "/api/search.php?q=" + encodeURIComponent(query);
        try {
            const data = await this.fetchJson(apiUrl, this.mainUrl + "/");
            if (Array.isArray(data)) {
                const results = data.map(item => this.resultFromItem(item)).filter(Boolean);
                if (results.length) return results;
            }
        } catch (e) {
            console.warn("[AnimeSlayer.to] JSON search failed: " + String(e));
        }
        // HTML fallback for changes to the site's JSON search response.
        const html = await this.fetchText(this.mainUrl + "/?s=" + encodeURIComponent(query), this.mainUrl + "/");
        return this.parseSearchHtml(html);
    }

    getJsString(objectText, key) {
        const re = new RegExp("(?:^|[,{])\\s*['\"]?" + key + "['\"]?\\s*:\\s*(['\"])([\\s\\S]*?)\\1");
        const m = re.exec(objectText);
        if (!m) return "";
        return m[2].replace(/\\(["'])/g, "$1").replace(/\\n/g, "\n");
    }

    arabicDigits(value) {
        const map = { "٠":"0", "١":"1", "٢":"2", "٣":"3", "٤":"4", "٥":"5", "٦":"6", "٧":"7", "٨":"8", "٩":"9" };
        return String(value || "").replace(/[٠-٩]/g, ch => map[ch]);
    }

    episodeNumber(value, fallback) {
        const text = this.arabicDigits(value);
        const match = text.match(/(?:الحلقة\s*)?(\d+(?:\.\d+)?)/i);
        const number = match ? Number(match[1]) : Number(fallback || 0);
        return Number.isFinite(number) ? number : 0;
    }

    fullEpisodeUrl(value, base) {
        const raw = String(value || "").trim();
        if (!raw) return "";
        if (/^https?:\/\//i.test(raw)) return raw;
        if (raw.indexOf("//") === 0) return "https:" + raw;
        const baseText = String(base || this.mainUrl + "/");
        const originMatch = baseText.match(/^(https?:\/\/[^/]+)/i);
        const origin = originMatch ? originMatch[1] : this.mainUrl;
        if (raw.charAt(0) === "/") return origin + raw;
        const basePath = baseText.replace(/[?#].*$/, "");
        const slash = basePath.lastIndexOf("/");
        return (slash >= 0 ? basePath.slice(0, slash + 1) : origin + "/") + raw;
    }

    parseTitleEpisodeArray(html, titlePage) {
        const block = html.match(/\b(?:const|let|var)\s+episodes\s*=\s*\[([\s\S]*?)\]\s*;/i);
        if (!block) return [];
        const out = [];
        const seen = new Set();
        const objects = block[1].match(/\{[^{}]*\}/g) || [];
        for (const objectText of objects) {
            const nMatch = objectText.match(/(?:^|[,{\s])n\s*:\s*(\d+)/);
            const title = this.getJsString(objectText, "title");
            const encodedHref = this.getJsString(objectText, "href");
            if (!encodedHref) continue;
            const watchPath = this.decodeHref(encodedHref);
            if (!watchPath || !/^(?:https?:\/\/[^/]+)?\/e\//i.test(watchPath)) continue;
            const url = this.fullEpisodeUrl(watchPath, titlePage);
            const number = this.episodeNumber(title, nMatch ? nMatch[1] : out.length + 1);
            if (!url || !number || seen.has(number)) continue;
            seen.add(number);
            out.push({ id: url, number: number, url: url, title: this.cleanTitle(title) || ("الحلقة " + number) });
        }
        return out;
    }

    parseEpisodesData(html, playerPage) {
        const block = html.match(/\b(?:const|let|var)\s+episodesData\s*=\s*\[([\s\S]*?)\]\s*(?:;|<\/script>|$)/i);
        if (!block) return [];
        const out = [];
        const seen = new Set();
        const objects = block[1].match(/\{[^{}]*\}/g) || [];
        for (const objectText of objects) {
            const title = this.getJsString(objectText, "title");
            const watchUrl = this.getJsString(objectText, "watchUrl");
            const number = this.episodeNumber(title, out.length + 1);
            if (!watchUrl || !number || seen.has(number)) continue;
            let url = "";
            if (/^https?:\/\//i.test(watchUrl) || watchUrl.indexOf("/") === 0) {
                url = this.fullEpisodeUrl(watchUrl, playerPage);
            } else {
                url = playerPage.split("#")[0] + "#" + watchUrl.replace(/^#/, "");
            }
            if (!url) continue;
            seen.add(number);
            out.push({ id: url, number: number, url: url, title: this.cleanTitle(title) || ("الحلقة " + number) });
        }
        return out;
    }

    findWatchPage(html, titlePage) {
        const anchors = html.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
        for (const anchor of anchors) {
            const hrefMatch = anchor.match(/\bhref\s*=\s*["']([^"']+)["']/i);
            if (!hrefMatch) continue;
            const href = hrefMatch[1];
            const text = this.cleanTitle(anchor);
            if (!/\/e\//i.test(href)) continue;
            if (!/(شاهد\s+الآن|شاهد\s+الأن|مشاهدة\s+الحلقات|ابدأ\s+المشاهدة|watch\s+now)/i.test(text)) continue;
            return this.fullEpisodeUrl(href, titlePage);
        }
        return "";
    }

    async findEpisodes(id) {
        const titlePage = this.titleUrl(id);
        const html = await this.fetchText(titlePage, this.mainUrl + "/");
        let episodes = this.parseTitleEpisodeArray(html, titlePage);
        if (episodes.length) return episodes.sort((a, b) => a.number - b.number);

        let playerPage = this.findWatchPage(html, titlePage);
        if (!playerPage) {
            // In this site a title card can expose the watch route through an XOR data-href.
            const hrefs = Array.from(html.matchAll(/data-href=["']([A-Za-z0-9+/=]+)["']/g));
            for (const match of hrefs) {
                const decoded = this.decodeHref(match[1]);
                if (decoded && decoded.indexOf("/e/") === 0) {
                    playerPage = this.fullEpisodeUrl(decoded, titlePage);
                    break;
                }
            }
        }
        if (playerPage) {
            const playerHtml = await this.fetchText(playerPage.split("#")[0], titlePage);
            episodes = this.parseEpisodesData(playerHtml, playerPage);
        }
        if (!episodes.length) {
            throw new Error("[AnimeSlayer.to] No usable episode list was found in the title/watch page.");
        }
        return episodes.sort((a, b) => a.number - b.number);
    }

    async getFlareConfig() {
        const now = Date.now();
        if (this.flareCache && now - this.flareCacheAt < 600000) return this.flareCache;
        const config = await this.fetchJson(this.flareUrl, this.mainUrl + "/");
        const first = String(config && config.first || "");
        const sec = String(config && config.sec || "");
        if (!/^https?:\/\//i.test(first) || !/^https?:\/\//i.test(sec)) {
            throw new Error("[AnimeSlayer.to] Flare config did not provide first/sec endpoints.");
        }
        this.flareCache = { first: first, sec: sec };
        this.flareCacheAt = now;
        return this.flareCache;
    }

    async extractVideos(iframeUrl, episodePage) {
        const iframeHtml = await this.fetchText(iframeUrl, episodePage);
        const originMatch = String(iframeUrl).match(/^(https?:\/\/[^/]+)/i);
        const origin = originMatch ? originMatch[1] : this.mainUrl;
        const headers = { "User-Agent": this.userAgent, "Referer": origin + "/" };
        const sources = [];
        const seen = new Set();
        const add = (raw, label, resolution) => {
            let url = String(raw || "").replace(/\\\//g, "/").replace(/&amp;/g, "&").trim();
            if (!url) return;
            url = this.fullEpisodeUrl(url, iframeUrl);
            if (!url) return;
            if (!/^https?:\/\//i.test(url) || seen.has(url)) return;
            if (!/\.(?:m3u8|mp4|webm|mkv)(?:[?#]|$)/i.test(url)) return;
            seen.add(url);
            const qualityText = String(label || resolution || "");
            const qualityMatch = qualityText.match(/(2160|1440|1080|720|480|360)\s*p?/i);
            const quality = qualityMatch ? qualityMatch[1] + "p" : (qualityText || "auto");
            const type = /\.m3u8(?:[?#]|$)/i.test(url) ? "m3u8" :
                (/\.mp4(?:[?#]|$)/i.test(url) ? "mp4" : "unknown");
            sources.push({ url: url, type: type, quality: quality, subtitles: [], _headers: headers });
        };

        const blocks = iframeHtml.match(/src\s*:\s*["'][^"']+["'][^{}]*(?:}|$)/gi) || [];
        for (const item of blocks) {
            const src = item.match(/src\s*:\s*["']([^"']+)["']/i);
            const label = item.match(/label\s*:\s*["']([^"']+)["']/i);
            const resolution = item.match(/\bres\s*:\s*["']?([0-9a-zA-Z]+)["']?/i);
            if (src) add(src[1], label && label[1], resolution && resolution[1]);
        }
        const mediaLinks = iframeHtml.match(/https?:\\?\/\\?\/[^"'<>\\\s]+?\.(?:m3u8|mp4|webm|mkv)(?:\?[^"'<>\\\s]*)?/gi) || [];
        for (const raw of mediaLinks) add(raw);
        return sources;
    }

    async findEpisodeServer(episode, server) {
        const raw = String(episode && (episode.url || episode.id) || "");
        const urlMatch = raw.match(/^(https?:\/\/[^/]+)(\/[^?#]*)(\?[^#]*)?(?:#(.*))?$/i);
        if (!urlMatch) throw new Error("[AnimeSlayer.to] Invalid episode URL: " + raw);
        const origin = urlMatch[1];
        const path = urlMatch[2];
        const search = urlMatch[3] || "";
        const hash = urlMatch[4] || "";
        if (!hash) throw new Error("[AnimeSlayer.to] Episode URL has no player token.");
        const segments = path.split("/").filter(Boolean);
        const finalSegment = segments.length ? segments[segments.length - 1] : "";
        const pe = finalSegment.split("-");
        const peValue = pe.length ? pe[pe.length - 1] : "";
        if (!peValue) throw new Error("[AnimeSlayer.to] Could not read player id from episode URL.");

        const episodePage = origin + path + search;
        const playerHtml = await this.fetchText(episodePage, this.mainUrl + "/");
        const getConst = (name) => {
            const re = new RegExp("\\bconst\\s+" + name + "\\s*=\\s*['\"]([^'\"]*)['\"]");
            const match = re.exec(playerHtml);
            return match ? match[1] : "";
        };
        const pageValues = {
            name: getConst("name"),
            san: getConst("san"),
            mwsem: getConst("mwsem"),
            bool: getConst("bool") || "no"
        };
        const missing = ["name", "san", "mwsem"].filter(key => !pageValues[key]);
        if (missing.length) {
            throw new Error("[AnimeSlayer.to] Episode page is missing player constants: " + missing.join(", "));
        }

        const flare = await this.getFlareConfig();
        const first = await this.postForm(flare.first, { pe: peValue, hash: hash }, episodePage);
        const aid = String(first && first.a || "");
        const info = String(first && first.b || "");
        const episodeParam = String(first && first.c || "");
        const keyn = String(first && first.d || "");
        if (!aid || !info || !keyn) throw new Error("[AnimeSlayer.to] First player handshake missed required values.");

        const second = await this.postForm(flare.sec, {
            keyn: keyn,
            name: pageValues.name,
            pe: episodeParam,
            bool: pageValues.bool,
            id: aid,
            info: info,
            san: pageValues.san,
            mwsem: pageValues.mwsem
        }, episodePage);

        let rawServers = second && second.servers;
        if (!rawServers || typeof rawServers !== "object") {
            throw new Error("[AnimeSlayer.to] Server handshake returned no server map.");
        }
        const serverEntries = Array.isArray(rawServers) ? rawServers.map((entry, i) => {
            if (typeof entry === "string") return ["server-" + i, entry];
            const name = entry.name || entry.key || entry.server || entry.id || "server-" + i;
            const value = entry.enc || entry.value || entry.url || entry.data || "";
            return [String(name), String(value)];
        }) : Object.keys(rawServers).map(name => [name, String(rawServers[name] || "")]);

        const allSources = [];
        for (const [serverName, encryptedUrl] of serverEntries) {
            if (!encryptedUrl) continue;
            let iframeUrl = encryptedUrl;
            if (!/^https?:\/\//i.test(iframeUrl)) {
                iframeUrl = this.xorBase64(encryptedUrl, this.serverXorKey);
            }
            if (!/^https?:\/\//i.test(iframeUrl)) continue;
            if (/\.(?:m3u8|mp4)(?:[?#]|$)/i.test(iframeUrl)) {
                const type = /\.m3u8(?:[?#]|$)/i.test(iframeUrl) ? "m3u8" : "mp4";
                allSources.push({
                    url: iframeUrl, type: type, quality: "auto", subtitles: [],
                    _headers: { "User-Agent": this.userAgent, "Referer": this.mainUrl + "/" }
                });
                continue;
            }
            try {
                const extracted = await this.extractVideos(iframeUrl, episodePage);
                for (const source of extracted) {
                    source._server = serverName;
                    allSources.push(source);
                }
            } catch (e) {
                console.warn("[AnimeSlayer.to] Server " + serverName + " failed: " + String(e));
            }
        }

        const unique = [];
        const seen = new Set();
        for (const source of allSources) {
            if (!seen.has(source.url)) { seen.add(source.url); unique.push(source); }
        }
        if (!unique.length) throw new Error("[AnimeSlayer.to] Servers were returned but no direct MP4/HLS links could be extracted.");

        const videoSources = unique.map(source => ({
            url: source.url,
            type: source.type,
            quality: source.quality,
            label: source._server || "",
            subtitles: []
        }));
        const headers = unique[0]._headers || { "User-Agent": this.userAgent, "Referer": episodePage };
        return { server: server || "default", headers: headers, videoSources: videoSources };
    }
}
