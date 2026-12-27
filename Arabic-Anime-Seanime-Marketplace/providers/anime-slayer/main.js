class Provider {
    constructor() {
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
        return ["default"];
    }

    headers(referer) {
        const h = {
            "User-Agent": this.userAgent,
            "Accept": "text/html,application/xhtml+xml,application/json,*/*",
            "Accept-Language": "ar,en;q=0.8"
        };
        if (referer) h["Referer"] = referer;
        return h;
    }

    originOf(url) {
        const m = String(url || "").match(/^(https?:\/\/[^/]+)/i);
        return m ? m[1] : this.mainUrl;
    }

    fullUrl(rawValue, base) {
        const raw = String(rawValue || "").trim();
        if (!raw) return "";
        if (/^https?:\/\//i.test(raw)) return raw;
        if (raw.indexOf("//") === 0) return "https:" + raw;
        const origin = this.originOf(base || this.mainUrl + "/");
        if (raw.charAt(0) === "/") return origin + raw;
        const baseText = String(base || this.mainUrl + "/").replace(/[?#].*$/, "");
        const slash = baseText.lastIndexOf("/");
        return (slash >= 0 ? baseText.slice(0, slash + 1) : origin + "/") + raw;
    }

    errorMessage(error) {
        if (error === null || error === undefined) return "unknown error";
        if (error && error.message) return String(error.message);
        try {
            const encoded = JSON.stringify(error);
            if (encoded && encoded !== "{}") return encoded;
        } catch (e) {}
        return String(error);
    }

    async requestText(url, referer, method, body, extraHeaders, noCloudFlareBypass) {
        const headers = this.headers(referer);
        if (extraHeaders) {
            Object.keys(extraHeaders).forEach(key => { headers[key] = String(extraHeaders[key]); });
        }
        const options = {
            method: method || "GET",
            headers: headers,
            noCloudflareBypass: !!noCloudFlareBypass
        };
        if (body !== undefined && body !== null) options.body = body;

        const retryPlain = async (reason) => {
            const detail = String(reason || "unknown request error");
            if (!noCloudFlareBypass && this.originOf(url) === this.mainUrl) {
                console.warn("[AnimeSlayer.to] Chrome-impersonated request failed; retrying without Cloudflare bypass. url=" + url + " reason=" + detail);
                try {
                    return await this.requestText(url, referer, method, body, extraHeaders, true);
                } catch (retryError) {
                    throw new Error("AnimeSlayer request failed. Primary attempt: " + detail +
                        ". Plain HTTP fallback: " + this.errorMessage(retryError));
                }
            }
            throw new Error("AnimeSlayer request failed (" + (method || "GET") + ") " + url + ": " + detail);
        };

        let res;
        try {
            res = await fetch(url, options);
        } catch (e) {
            return await retryPlain("network fetch rejected: " + this.errorMessage(e));
        }

        let text;
        try {
            text = await res.text();
        } catch (e) {
            return await retryPlain("could not read response body: " + this.errorMessage(e));
        }

        if (!res || res.status < 200 || res.status >= 300) {
            return await retryPlain("HTTP " + (res ? res.status : "no response") +
                (text ? ": " + text.slice(0, 180) : ""));
        }

        const opening = text.slice(0, 8000);
        if (/<title[^>]*>\s*(?:just a moment|access denied|attention required|captcha)/i.test(opening) ||
            /cf-chl-|__cf_chl_/i.test(opening)) {
            return await retryPlain("Cloudflare/access challenge returned instead of page content");
        }

        console.log("[AnimeSlayer.to] HTTP " + res.status + " " + (method || "GET") +
            " " + url + " chars=" + text.length +
            " cloudflareBypass=" + (!noCloudFlareBypass));
        return { text: text, url: String(res.url || url), status: res.status };
    }

    async fetchText(url, referer, noCloudFlareBypass) {
        const result = await this.requestText(url, referer, "GET", null, null, !!noCloudFlareBypass);
        return result.text;
    }

    async fetchJson(url, referer, noCloudFlareBypass) {
        const text = await this.fetchText(url, referer, noCloudFlareBypass);
        try { return JSON.parse(text); }
        catch (e) { throw new Error("AnimeSlayer returned invalid JSON from " + url); }
    }

    formEncode(values) {
        const parts = [];
        Object.keys(values || {}).forEach(key => {
            parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(String(values[key] == null ? "" : values[key])));
        });
        return parts.join("&");
    }

    async postForm(url, values, referer) {
        const origin = this.originOf(referer || this.mainUrl + "/");
        const body = this.formEncode(values);
        const result = await this.requestText(url, referer || this.mainUrl + "/", "POST", body, {
            "Origin": origin,
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "Accept": "application/json, text/plain, */*"
        });
        try { return JSON.parse(result.text); }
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
        let encoded = "";
        for (let i = 0; i < bytes.length; i++) {
            let hex = bytes[i].toString(16);
            if (hex.length < 2) hex = "0" + hex;
            encoded += "%" + hex;
        }
        try { return decodeURIComponent(encoded); }
        catch (e) {
            let out = "";
            for (let j = 0; j < bytes.length; j++) out += String.fromCharCode(bytes[j]);
            return out;
        }
    }

    xorBase64(input, key) {
        const bytes = this.base64Bytes(input);
        if (!bytes.length || !key) return "";
        const decoded = [];
        for (let i = 0; i < bytes.length; i++) {
            decoded.push(bytes[i] ^ key.charCodeAt(i % key.length));
        }
        return this.utf8FromBytes(decoded);
    }

    decodeHref(input) {
        const raw = String(input || "").trim();
        if (/^(?:https?:\/\/[^/]+)?\/(?:title|e)\//i.test(raw)) return raw;
        return this.xorBase64(raw, this.cardXorKey);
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
        let href = String(item.href || item.url || item.link || "");
        if (!href) return null;
        let decodedHref = this.decodeHref(href);
        if (decodedHref && /(?:^|\/)title\//i.test(decodedHref)) href = decodedHref;
        href = this.fullUrl(href, this.mainUrl + "/");
        const pathMatch = href.match(/\/title\/([^/?#]+)\/?$/i);
        let slug = pathMatch ? pathMatch[1] : "";
        if (!slug && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(String(item.slug || ""))) slug = String(item.slug);
        if (!slug && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(String(item.href || ""))) slug = String(item.href);
        try { slug = decodeURIComponent(slug); } catch (e) {}
        const title = this.cleanTitle(item.title || item.name || item.anime_name || slug.replace(/-/g, " "));
        if (!slug || !title) return null;
        return { id: slug, title: title, url: this.mainUrl + "/title/" + slug, subOrDub: "sub" };
    }

    parseSearchHtml(html) {
        const results = [];
        const seen = {};
        try {
            const $ = LoadDoc(html);
            $("[data-href]").each((index, element) => {
                const encoded = element.attr("data-href") || "";
                const decoded = this.decodeHref(encoded);
                if (!decoded || decoded.indexOf("/title/") !== 0) return;
                const slug = decoded.slice(7).split(/[?#]/)[0];
                if (!slug || seen[slug]) return;
                seen[slug] = true;
                let title = element.attr("title") || "";
                if (!title) title = element.find(".media-card-title").first().text();
                if (!title) title = element.find(".item-title").first().text();
                if (!title) title = element.find("h3").first().text();
                if (!title) title = element.find("img").first().attr("alt") || "";
                if (!title) title = element.text();
                title = this.cleanTitle(title) || slug.replace(/-/g, " ");
                results.push({ id: slug, title: title, url: this.mainUrl + "/title/" + slug, subOrDub: "sub" });
            });
        } catch (e) {
            console.warn("[AnimeSlayer.to] DOM search parser unavailable: " + String(e));
        }
        if (results.length) return results;

        const re = /data-href=["']([A-Za-z0-9+/=]+)["']/gi;
        let match;
        while ((match = re.exec(html)) !== null) {
            const decoded = this.decodeHref(match[1]);
            if (!decoded || decoded.indexOf("/title/") !== 0) continue;
            const slug = decoded.slice(7).split(/[?#]/)[0];
            if (!slug || seen[slug]) continue;
            seen[slug] = true;
            const context = html.slice(match.index, Math.min(html.length, match.index + 2600));
            const titleMatch = context.match(/(?:media-card-title|item-title)[^>]*>\s*([^<]+)/i);
            const altMatch = context.match(/<img[^>]*alt=["']([^"']*)["']/i);
            const title = this.cleanTitle((titleMatch && titleMatch[1]) || (altMatch && altMatch[1]) || slug.replace(/-/g, " "));
            results.push({ id: slug, title: title, url: this.mainUrl + "/title/" + slug, subOrDub: "sub" });
        }
        return results;
    }

    async search(options) {
        const query = String(options && options.query || "").trim();
        if (!query) return [];
        const queries = [query];
        const media = options && options.media;
        if (media) {
            if (media.romajiTitle && queries.indexOf(String(media.romajiTitle)) < 0) queries.push(String(media.romajiTitle));
            if (media.englishTitle && queries.indexOf(String(media.englishTitle)) < 0) queries.push(String(media.englishTitle));
        }

        for (let i = 0; i < queries.length && i < 3; i++) {
            const q = queries[i];
            try {
                const data = await this.fetchJson(this.mainUrl + "/api/search.php?q=" + encodeURIComponent(q), this.mainUrl + "/");
                let list = [];
                if (Array.isArray(data)) list = data;
                else if (data && Array.isArray(data.data)) list = data.data;
                else if (data && Array.isArray(data.results)) list = data.results;
                const results = [];
                for (let j = 0; j < list.length; j++) {
                    const item = this.resultFromItem(list[j]);
                    if (item) results.push(item);
                }
                if (results.length) return results;
            } catch (e) {
                console.warn("[AnimeSlayer.to] JSON search attempt failed: " + String(e));
            }

            try {
                const html = await this.fetchText(this.mainUrl + "/?s=" + encodeURIComponent(q), this.mainUrl + "/");
                const results = this.parseSearchHtml(html);
                if (results.length) return results;
            } catch (e) {
                console.warn("[AnimeSlayer.to] HTML search attempt failed: " + String(e));
            }
        }
        return [];
    }

    getJsString(objectText, key) {
        const re = new RegExp("(?:^|[,{])\\s*['\"]?" + key + "['\"]?\\s*:\\s*(['\"])([\\s\\S]*?)\\1");
        const m = re.exec(objectText);
        if (!m) return "";
        return m[2].replace(/\\(["'])/g, "$1").replace(/\\n/g, "\n");
    }

    getJsNumber(objectText, key) {
        const re = new RegExp("(?:^|[,{])\\s*['\"]?" + key + "['\"]?\\s*:\\s*(-?\\d+(?:\\.\\d+)?)");
        const m = re.exec(objectText);
        return m ? parseInt(m[1], 10) : 0;
    }

    objectLiterals(source) {
        const out = [];
        let depth = 0;
        let start = -1;
        let quote = "";
        let escaped = false;
        const text = String(source || "");
        for (let i = 0; i < text.length; i++) {
            const ch = text.charAt(i);
            if (quote) {
                if (escaped) escaped = false;
                else if (ch === "\\") escaped = true;
                else if (ch === quote) quote = "";
                continue;
            }
            if (ch === '"' || ch === "'" || ch === "\`") {
                quote = ch;
                continue;
            }
            if (ch === "{") {
                if (depth === 0) start = i;
                depth++;
            } else if (ch === "}" && depth > 0) {
                depth--;
                if (depth === 0 && start >= 0) {
                    out.push(text.slice(start, i + 1));
                    start = -1;
                }
            }
        }
        return out;
    }

    arrayBody(html, variableName) {
        const name = String(variableName || "");
        const re = new RegExp("\\b(?:const|let|var)\\s+" + name + "\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*(?:;|<\\/script>|$)", "i");
        const m = re.exec(String(html || ""));
        return m ? m[1] : "";
    }

    arabicDigits(value) {
        const map = { "٠":"0", "١":"1", "٢":"2", "٣":"3", "٤":"4", "٥":"5", "٦":"6", "٧":"7", "٨":"8", "٩":"9" };
        return String(value || "").replace(/[٠-٩]/g, ch => map[ch]);
    }

    episodeNumber(value, fallback) {
        const text = this.arabicDigits(value).trim();
        const labelled = text.match(/(?:الحلقة|episode|ep\.?)\s*#?\s*(\d+(?:\.\d+)?)/i);
        if (labelled) return parseInt(labelled[1], 10);
        const onlyNumber = text.match(/^(\d+(?:\.\d+)?)$/);
        if (onlyNumber) return parseInt(onlyNumber[1], 10);
        return parseInt(fallback, 10) || 0;
    }

    parseTitleEpisodeArray(html, titlePage) {
        const body = this.arrayBody(html, "episodes");
        if (!body) return [];
        const objects = this.objectLiterals(body);
        const out = [];
        const seen = {};
        for (let i = 0; i < objects.length; i++) {
            const objectText = objects[i];
            const title = this.getJsString(objectText, "title");
            const encodedHref = this.getJsString(objectText, "href");
            if (!encodedHref) continue;
            const watchPath = this.decodeHref(encodedHref);
            if (!watchPath || !/(?:^https?:\/\/[^/]+)?\/e\//i.test(watchPath)) continue;
            const n = this.getJsNumber(objectText, "n") || this.getJsNumber(objectText, "number");
            const number = n || this.episodeNumber(title, i + 1);
            const url = this.fullUrl(watchPath, titlePage);
            if (!url || number <= 0 || seen[number]) continue;
            seen[number] = true;
            out.push({ id: url, number: number, url: url, title: this.cleanTitle(title) || ("الحلقة " + number) });
        }
        return out;
    }

    parseEpisodesData(html, playerPage) {
        const body = this.arrayBody(html, "episodesData");
        if (!body) return [];
        const objects = this.objectLiterals(body);
        const out = [];
        const seen = {};
        for (let i = 0; i < objects.length; i++) {
            const objectText = objects[i];
            const title = this.getJsString(objectText, "title");
            const watchUrl = this.getJsString(objectText, "watchUrl") || this.getJsString(objectText, "href");
            if (!watchUrl) continue;
            const explicit = this.getJsNumber(objectText, "n") ||
                this.getJsNumber(objectText, "number") ||
                this.getJsNumber(objectText, "episode_number");
            const number = explicit || this.episodeNumber(title, i + 1);
            if (number <= 0 || seen[number]) continue;
            let url;
            if (/^https?:\/\//i.test(watchUrl) || watchUrl.charAt(0) === "/") {
                url = this.fullUrl(watchUrl, playerPage);
            } else {
                url = String(playerPage).split("#")[0] + "#" + watchUrl.replace(/^#/, "");
            }
            if (!url) continue;
            seen[number] = true;
            out.push({ id: url, number: number, url: url, title: this.cleanTitle(title) || ("الحلقة " + number) });
        }
        return out;
    }

    encodedDataHrefEntries(html) {
        const entries = [];
        try {
            const $ = LoadDoc(html);
            $("[data-href]").each((index, element) => {
                entries.push({
                    encoded: element.attr("data-href") || "",
                    text: element.text() || "",
                    title: element.attr("title") || "",
                    number: element.attr("data-number") || element.attr("data-ep") || ""
                });
            });
        } catch (e) {}
        if (entries.length) return entries;

        const source = String(html || "");
        const re = /data-href=["']([^"']+)["']/gi;
        let match;
        while ((match = re.exec(source)) !== null) {
            const after = source.slice(re.lastIndex, Math.min(source.length, re.lastIndex + 2600));
            const titleMatch =
                after.match(/(?:episode-title|ep-title|media-card-title)[^>]*>\s*([^<]+)/i) ||
                after.match(/<span[^>]*class=["'][^"']*(?:episode|ep)[^"']*["'][^>]*>\s*([^<]+)/i);
            const altMatch = after.match(/<img[^>]*alt=["']([^"']*)["']/i);
            const numberMatch = after.match(/(?:الحلقة|episode|ep\.?)\s*#?\s*([0-9٠-٩]+)/i);
            const firstTagEnd = after.indexOf(">");
            const visible = firstTagEnd >= 0 ? after.slice(firstTagEnd + 1) : after;
            const visibleText = this.stripHtml(visible.slice(0, 500));
            entries.push({
                encoded: match[1],
                text: (titleMatch && titleMatch[1]) || (altMatch && altMatch[1]) || visibleText,
                title: "",
                number: (numberMatch && numberMatch[1]) || ""
            });
        }
        return entries;
    }

    parseEncodedEpisodeLinks(html, basePage) {
        const entries = this.encodedDataHrefEntries(html);
        const out = [];
        const seen = {};
        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            const watchPath = this.decodeHref(entry.encoded);
            if (!watchPath || !/(?:^https?:\/\/[^/]+)?\/e\//i.test(watchPath)) continue;
            const labelled = entry.number || entry.title || entry.text;
            const number = this.episodeNumber(labelled, i + 1);
            const url = this.fullUrl(watchPath, basePage);
            if (!url || number <= 0 || seen[number]) continue;
            seen[number] = true;
            const title = this.cleanTitle(entry.title || entry.text) || ("الحلقة " + number);
            out.push({ id: url, number: number, url: url, title: title });
        }
        return out;
    }

    findWatchPage(html, titlePage) {
        let firstEpisode = "";
        let firstCta = "";
        try {
            const $ = LoadDoc(html);
            $("a[href]").each((index, element) => {
                const href = String(element.attr("href") || "");
                if (href.indexOf("/e/") < 0) return;
                const target = this.fullUrl(href, titlePage);
                if (!target) return;
                if (!firstEpisode) firstEpisode = target;
                const text = this.cleanTitle(element.text() || "");
                const cta = /(شاهد\s*(?:ال)?(?:ا|أ|آ)ن|مشاهدة\s+الحلقات|ابدأ\s+المشاهدة|watch\s+now)/i.test(text);
                if (cta && !firstCta) firstCta = target;
            });
        } catch (e) {}

        if (firstCta) return firstCta;
        if (firstEpisode) return firstEpisode;

        const anchors = String(html || "").match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
        let first = "";
        for (let i = 0; i < anchors.length; i++) {
            const hrefMatch = anchors[i].match(/\bhref\s*=\s*["']([^"']+)["']/i);
            if (!hrefMatch || hrefMatch[1].indexOf("/e/") < 0) continue;
            const target = this.fullUrl(hrefMatch[1], titlePage);
            if (!first) first = target;
            const text = this.cleanTitle(anchors[i]);
            if (/(شاهد\s*(?:ال)?(?:ا|أ|آ)ن|مشاهدة\s+الحلقات|ابدأ\s+المشاهدة|watch\s+now)/i.test(text)) return target;
        }
        if (first) return first;

        const entries = this.encodedDataHrefEntries(html);
        for (let j = 0; j < entries.length; j++) {
            const decoded = this.decodeHref(entries[j].encoded);
            if (decoded && /(?:^https?:\/\/[^/]+)?\/e\//i.test(decoded)) return this.fullUrl(decoded, titlePage);
        }
        return "";
    }

    async findEpisodes(id) {
        const titlePage = this.titleUrl(id);
        console.log("[AnimeSlayer.to] findEpisodes id=" + String(id) + " page=" + titlePage);
        let html;
        try {
            html = await this.fetchText(titlePage, undefined, true);
        } catch (e) {
            const detail = this.errorMessage(e);
            console.error("[AnimeSlayer.to] title-page request failed: " + detail);
            throw new Error("[AnimeSlayer.to] Could not load title page: " + detail);
        }
        console.log("[AnimeSlayer.to] title page received, chars=" + html.length);

        let episodes = this.parseTitleEpisodeArray(html, titlePage);
        if (episodes.length) {
            console.log("[AnimeSlayer.to] found title-page episodes=" + episodes.length);
            return episodes.sort((a, b) => a.number - b.number);
        }

        episodes = this.parseEpisodesData(html, titlePage);
        if (episodes.length) {
            console.log("[AnimeSlayer.to] found title-page episodesData=" + episodes.length);
            return episodes.sort((a, b) => a.number - b.number);
        }

        episodes = this.parseEncodedEpisodeLinks(html, titlePage);
        if (episodes.length) {
            console.log("[AnimeSlayer.to] found encoded episode links=" + episodes.length);
            return episodes.sort((a, b) => a.number - b.number);
        }

        const playerPage = this.findWatchPage(html, titlePage);
        if (playerPage) {
            console.log("[AnimeSlayer.to] trying player page=" + playerPage.split("#")[0]);
            const playerHtml = await this.fetchText(playerPage.split("#")[0], undefined, true);
            episodes = this.parseEpisodesData(playerHtml, playerPage);
            if (!episodes.length) episodes = this.parseTitleEpisodeArray(playerHtml, playerPage);
            if (!episodes.length) episodes = this.parseEncodedEpisodeLinks(playerHtml, playerPage);
        }

        if (!episodes.length) {
            const hasEpisodeScript = /(?:const|let|var)\s+(?:episodes|episodesData)\s*=/i.test(html);
            throw new Error("[AnimeSlayer.to] No episode list parsed from title page. chars=" +
                html.length + ", episodeScript=" + hasEpisodeScript + ", page=" + titlePage);
        }
        console.log("[AnimeSlayer.to] final episode count=" + episodes.length);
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
        console.log("[AnimeSlayer.to] Flare endpoints loaded");
        return this.flareCache;
    }

    async extractVideos(iframeUrl, episodePage) {
        const iframeHtml = await this.fetchText(iframeUrl, episodePage);
        const origin = this.originOf(iframeUrl);
        const headers = { "User-Agent": this.userAgent, "Referer": origin + "/" };
        const sources = [];
        const seen = {};

        const add = (raw, label, resolution) => {
            let url = String(raw || "").replace(/\\\//g, "/").replace(/&amp;/g, "&").trim();
            if (!url) return;
            url = this.fullUrl(url, iframeUrl);
            if (!url || !/^https?:\/\//i.test(url) || seen[url]) return;
            if (!/\.(?:m3u8|mp4|webm|mkv)(?:[?#]|$)/i.test(url)) return;
            seen[url] = true;
            const qualityText = String(label || resolution || "");
            const qualityMatch = qualityText.match(/(2160|1440|1080|720|480|360)\s*p?/i);
            const quality = qualityMatch ? qualityMatch[1] + "p" : (qualityText || "auto");
            const type = /\.m3u8(?:[?#]|$)/i.test(url) ? "m3u8" :
                (/\.mp4(?:[?#]|$)/i.test(url) ? "mp4" : "unknown");
            sources.push({ url: url, type: type, quality: quality, subtitles: [], _headers: headers });
        };

        const videosBody = this.arrayBody(iframeHtml, "videos");
        if (videosBody) {
            const videoObjects = this.objectLiterals(videosBody);
            for (let i = 0; i < videoObjects.length; i++) {
                const item = videoObjects[i];
                add(this.getJsString(item, "src") || this.getJsString(item, "file"),
                    this.getJsString(item, "label"),
                    this.getJsString(item, "res") || this.getJsString(item, "quality"));
            }
        }

        const srcObjects = iframeHtml.match(/src\s*:\s*["'][^"']+["'][^{}]*(?:}|$)/gi) || [];
        for (let j = 0; j < srcObjects.length; j++) {
            const item = srcObjects[j];
            const src = item.match(/src\s*:\s*["']([^"']+)["']/i);
            const label = item.match(/label\s*:\s*["']([^"']+)["']/i);
            const resolution = item.match(/\bres\s*:\s*["']?([0-9a-zA-Z]+)["']?/i);
            if (src) add(src[1], label && label[1], resolution && resolution[1]);
        }

        const mediaRegex = /https?:\\?\/\\?\/[^"'<>\\\s]+?\.(?:m3u8|mp4|webm|mkv)(?:\?[^"'<>\\\s]*)?/gi;
        let mediaMatch;
        while ((mediaMatch = mediaRegex.exec(iframeHtml)) !== null) add(mediaMatch[0]);
        return sources;
    }

    async findEpisodeServer(episode, server) {
        const raw = String(episode && (episode.url || episode.id) || "");
        const urlMatch = raw.match(/^(https?:\/\/[^/]+)(\/[^?#]*)(\?[^#]*)?(?:#(.*))?$/i);
        if (!urlMatch) throw new Error("[AnimeSlayer.to] Invalid episode URL: " + raw);
        const origin = urlMatch[1];
        const path = urlMatch[2];
        const query = urlMatch[3] || "";
        const hash = urlMatch[4] || "";
        if (!hash) throw new Error("[AnimeSlayer.to] Episode URL has no player token.");
        const segments = path.split("/").filter(Boolean);
        const finalSegment = segments.length ? segments[segments.length - 1] : "";
        const parts = finalSegment.split("-");
        const pe = parts.length ? parts[parts.length - 1] : "";
        if (!pe) throw new Error("[AnimeSlayer.to] Could not read player id from episode URL.");

        const episodePage = origin + path + query;
        let playerHtml;
        try {
            playerHtml = await this.fetchText(episodePage, undefined, true);
        } catch (e) {
            const detail = this.errorMessage(e);
            console.error("[AnimeSlayer.to] episode-page request failed: " + detail);
            throw new Error("[AnimeSlayer.to] Could not load episode page: " + detail);
        }
        const getConst = (name) => {
            const re = new RegExp("\\b(?:const|let|var)\\s+" + name + "\\s*=\\s*['\"]([^'\"]*)['\"]");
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
        if (missing.length) throw new Error("[AnimeSlayer.to] Episode page missing player constants: " + missing.join(", "));

        const flare = await this.getFlareConfig();
        const first = await this.postForm(flare.first, { pe: pe, hash: hash }, episodePage);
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

        const rawServers = second && second.servers;
        const entries = [];
        if (rawServers && typeof rawServers === "object") {
            if (Array.isArray(rawServers)) {
                for (let i = 0; i < rawServers.length; i++) {
                    const entry = rawServers[i];
                    if (typeof entry === "string") entries.push(["server-" + i, entry]);
                    else if (entry && typeof entry === "object") {
                        const name = entry.name || entry.key || entry.server || entry.id || ("server-" + i);
                        const value = entry.enc || entry.value || entry.url || entry.data || "";
                        if (value) entries.push([String(name), String(value)]);
                    }
                }
            } else {
                Object.keys(rawServers).forEach(name => {
                    if (rawServers[name]) entries.push([name, String(rawServers[name])]);
                });
            }
        }
        if (!entries.length && second && second.data) {
            entries.push([String(second.auto || "auto"), String(second.data)]);
        }
        if (!entries.length) throw new Error("[AnimeSlayer.to] Player handshake returned no usable servers.");

        const allSources = [];
        for (let i = 0; i < entries.length; i++) {
            const serverName = entries[i][0];
            const encrypted = entries[i][1];
            let iframeUrl = encrypted;
            if (!/^https?:\/\//i.test(iframeUrl)) iframeUrl = this.xorBase64(encrypted, this.serverXorKey);
            if (!/^https?:\/\//i.test(iframeUrl)) continue;

            if (/\.(?:m3u8|mp4)(?:[?#]|$)/i.test(iframeUrl)) {
                const type = /\.m3u8(?:[?#]|$)/i.test(iframeUrl) ? "m3u8" : "mp4";
                allSources.push({
                    url: iframeUrl,
                    type: type,
                    quality: "auto",
                    label: serverName,
                    subtitles: [],
                    _headers: { "User-Agent": this.userAgent, "Referer": this.mainUrl + "/" }
                });
                continue;
            }

            try {
                const extracted = await this.extractVideos(iframeUrl, episodePage);
                for (let j = 0; j < extracted.length; j++) {
                    extracted[j]._server = serverName;
                    allSources.push(extracted[j]);
                }
            } catch (e) {
                console.warn("[AnimeSlayer.to] server " + serverName + " extraction failed: " + String(e));
            }
        }

        const unique = [];
        const seen = {};
        for (let i = 0; i < allSources.length; i++) {
            if (!seen[allSources[i].url]) {
                seen[allSources[i].url] = true;
                unique.push(allSources[i]);
            }
        }
        if (!unique.length) throw new Error("[AnimeSlayer.to] Servers returned, but no MP4/HLS source was extracted.");

        const videoSources = unique.map(source => ({
            url: source.url,
            type: source.type,
            quality: source.quality || "auto",
            label: source._server || source.label || "",
            subtitles: []
        }));
        const headers = unique[0]._headers || { "User-Agent": this.userAgent, "Referer": episodePage };
        return { server: server || "default", headers: headers, videoSources: videoSources };
    }
}
