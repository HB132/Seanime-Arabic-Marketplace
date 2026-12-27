class Provider {
    constructor() {
        this.mirrors = [
            "https://animeblkom.net",
            "https://animeblkom.tv",
            "https://blkom.com"
        ];
        this.mainUrl = this.mirrors[0];
        this.userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
    }

    getSettings() {
        return { episodeServers: ["default"], supportsDub: false };
    }

    getEpisodeServers() {
        return ["default"];
    }

    originOf(url) {
        const m = String(url || "").match(/^(https?:\/\/[^/]+)/i);
        return m ? m[1] : this.mainUrl;
    }

    isSiteOrigin(origin) {
        const value = String(origin || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");
        for (let i = 0; i < this.mirrors.length; i++) {
            const host = this.mirrors[i].replace(/^https?:\/\//, "").replace(/^www\./, "");
            if (value === host) return true;
        }
        return false;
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

    requestTargets(url) {
        const raw = String(url || "").trim();
        if (!/^https?:\/\//i.test(raw)) {
            const path = raw.charAt(0) === "/" ? raw : "/" + raw;
            return this.mirrors.map(domain => domain + path);
        }
        const origin = this.originOf(raw);
        if (!this.isSiteOrigin(origin)) return [raw];
        const rest = raw.slice(origin.length) || "/";
        return this.mirrors.map(domain => domain + rest);
    }

    mapReferer(referer, targetUrl) {
        if (!referer) return this.originOf(targetUrl) + "/";
        const origin = this.originOf(referer);
        const targetOrigin = this.originOf(targetUrl);
        if (this.isSiteOrigin(origin) && this.isSiteOrigin(targetOrigin)) {
            const rest = referer.slice(origin.length) || "/";
            return targetOrigin + rest;
        }
        return referer;
    }

    async requestText(url, referer) {
        const targets = this.requestTargets(url);
        const failures = [];
        for (let i = 0; i < targets.length; i++) {
            const target = targets[i];
            const headers = {
                "User-Agent": this.userAgent,
                "Accept": "text/html,application/xhtml+xml,application/json,*/*",
                "Accept-Language": "ar,en-US;q=0.9,en;q=0.8",
                "Referer": this.mapReferer(referer, target)
            };
            try {
                const response = await fetch(target, { method: "GET", headers: headers });
                const body = await response.text();
                const status = response && typeof response.status === "number" ? response.status : 0;
                const challenge = /just a moment|cf-chl-|__cf_chl_|cloudflare.*challenge|attention required/i.test(body.slice(0, 10000));
                if (status >= 200 && status < 300 && body && !challenge) {
                    this.mainUrl = this.originOf(String(response.url || target));
                    console.log("[AnimeBlkom] GET " + target + " status=" + status + " chars=" + body.length);
                    return { text: body, url: String(response.url || target), status: status };
                }
                failures.push(target + " => HTTP " + status + (challenge ? " Cloudflare challenge" : ""));
                console.warn("[AnimeBlkom] request rejected: " + failures[failures.length - 1]);
            } catch (error) {
                failures.push(target + " => " + this.errorMessage(error));
                console.warn("[AnimeBlkom] request failed: " + failures[failures.length - 1]);
            }
        }
        throw new Error("[AnimeBlkom] Could not fetch " + url + ". " + failures.join(" | "));
    }

    errorMessage(error) {
        if (error === null || error === undefined) return "unknown error";
        if (error && error.message) return String(error.message);
        try {
            const value = JSON.stringify(error);
            if (value && value !== "{}") return value;
        } catch (e) {}
        return String(error);
    }

    normalizeDigits(value) {
        return String(value || "").replace(/[٠-٩۰-۹]/g, ch => {
            const code = ch.charCodeAt(0);
            if (code >= 1632 && code <= 1641) return String(code - 1632);
            if (code >= 1776 && code <= 1785) return String(code - 1776);
            return ch;
        });
    }

    cleanText(value) {
        return String(value || "").replace(/\s+/g, " ").trim();
    }

    episodeNumber(value, fallback) {
        const text = this.normalizeDigits(value);
        const labelled = text.match(/(?:الحلقة|episode|ep\.?)\s*#?\s*(\d+(?:\.\d+)?)/i);
        const any = labelled || text.match(/(\d+(?:\.\d+)?)/);
        const number = any ? parseFloat(any[1]) : fallback;
        return isFinite(number) && number > 0 ? Math.floor(number) : fallback;
    }

    async searchSite(query, page) {
        const path = "/search?query=" + encodeURIComponent(String(query || "").trim()) +
            "&page=" + String(page || 1);
        const result = await this.requestText(path, null);
        const matches = [];
        const seen = {};
        try {
            const $ = LoadDoc(result.text);
            $("div.contents div.poster > a").each((index, element) => {
                const href = element.attr("href") || "";
                const image = element.find("img").first();
                const title = this.cleanText(image.attr("alt") || element.attr("title") || element.text()).replace(/\s*poster\s*$/i, "");
                const cover = image.attr("data-original") || image.attr("data-src") || image.attr("src") || "";
                const url = this.fullUrl(href, result.url);
                if (!href || !title || !url || seen[url]) return;
                seen[url] = true;
                matches.push({
                    id: url,
                    title: title,
                    url: url,
                    subOrDub: "sub",
                    image: cover ? this.fullUrl(cover, result.url) : undefined
                });
            });
        } catch (error) {
            console.warn("[AnimeBlkom] DOM search parse failed: " + this.errorMessage(error));
        }

        if (matches.length === 0) {
            const anchors = result.text.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
            for (let i = 0; i < anchors.length; i++) {
                const hrefMatch = anchors[i].match(/\bhref\s*=\s*["']([^"']+)["']/i);
                const altMatch = anchors[i].match(/\balt\s*=\s*["']([^"']+)["']/i);
                if (!hrefMatch || !altMatch) continue;
                const url = this.fullUrl(hrefMatch[1], result.url);
                const title = this.cleanText(altMatch[1]).replace(/\s*poster\s*$/i, "");
                if (!title || !/\/anime\//i.test(url) || seen[url]) continue;
                seen[url] = true;
                matches.push({ id: url, title: title, url: url, subOrDub: "sub" });
            }
        }
        return matches;
    }

    async search(options) {
        const query = String(options && options.query || "").trim();
        if (!query) return [];
        let results = [];
        const queries = [query];
        const media = options && options.media;
        if (media) {
            if (media.englishTitle && queries.indexOf(media.englishTitle) < 0) queries.push(media.englishTitle);
            if (media.romajiTitle && queries.indexOf(media.romajiTitle) < 0) queries.push(media.romajiTitle);
            if (media.synonyms && media.synonyms.length) {
                for (let i = 0; i < media.synonyms.length && queries.length < 4; i++) {
                    const name = String(media.synonyms[i] || "").trim();
                    if (name && queries.indexOf(name) < 0) queries.push(name);
                }
            }
        }
        for (let i = 0; i < queries.length; i++) {
            results = await this.searchSite(queries[i], 1);
            if (results.length) break;
        }
        console.log("[AnimeBlkom] search query=" + query + " results=" + results.length);
        return results;
    }

    parseEpisodes(html, pageUrl) {
        const episodes = [];
        const seen = {};
        try {
            const $ = LoadDoc(html);
            const nodes = $("ul.episodes-links li a");
            nodes.each((index, element) => {
                const href = element.attr("href") || "";
                if (!href) return;
                const url = this.fullUrl(href, pageUrl);
                if (!url || seen[url]) return;
                const third = element.find("span:nth-child(3)").first().text();
                const first = element.find("span:nth-child(1)").first().text();
                const allText = this.cleanText(element.text());
                const number = this.episodeNumber(third || allText, index + 1);
                const title = this.cleanText((third || allText) + (first ? " : " + first : ""));
                seen[url] = true;
                episodes.push({
                    id: url,
                    number: number,
                    url: url,
                    title: title || ("الحلقة " + number)
                });
            });

            if (episodes.length === 0) {
                $("a[href*='/episode/'], a[href*='/episodes/']").each((index, element) => {
                    const href = element.attr("href") || "";
                    const url = this.fullUrl(href, pageUrl);
                    if (!href || !url || seen[url]) return;
                    const title = this.cleanText(element.text());
                    const number = this.episodeNumber(title, index + 1);
                    seen[url] = true;
                    episodes.push({ id: url, number: number, url: url, title: title || ("الحلقة " + number) });
                });
            }
        } catch (error) {
            console.warn("[AnimeBlkom] episode DOM parse failed: " + this.errorMessage(error));
        }
        episodes.sort((a, b) => a.number - b.number);
        return episodes;
    }

    async findEpisodes(id) {
        const pageUrl = this.fullUrl(id, this.mainUrl + "/");
        console.log("[AnimeBlkom] findEpisodes page=" + pageUrl);
        const result = await this.requestText(pageUrl, null);
        let episodes = this.parseEpisodes(result.text, result.url);
        if (episodes.length === 0) {
            try {
                const $ = LoadDoc(result.text);
                const title = $("div.name.col-xs-12 span h1").first().text() ||
                    $("h1").first().text() || "فيلم";
                if (/\/movies?\//i.test(result.url)) {
                    episodes = [{ id: result.url, number: 1, url: result.url, title: this.cleanText(title) }];
                }
            } catch (error) {}
        }
        if (episodes.length === 0) {
            throw new Error("[AnimeBlkom] No episodes found on title page: " + result.url);
        }
        console.log("[AnimeBlkom] episodes found=" + episodes.length);
        return episodes;
    }

    inferType(url) {
        if (/\.m3u8(?:[?#]|$)/i.test(url)) return "m3u8";
        if (/\.mp4(?:[?#]|$)/i.test(url)) return "mp4";
        return "unknown";
    }

    inferQuality(value) {
        const match = String(value || "").match(/(2160|1440|1080|720|480|360)\s*p?/i);
        return match ? match[1] + "p" : "auto";
    }

    addMediaSource(list, seen, rawUrl, label, baseUrl, referer) {
        let url = String(rawUrl || "").replace(/\\\//g, "/").replace(/&amp;/g, "&").replace(/&#038;/g, "&").trim();
        if (!url) return;
        url = this.fullUrl(url, baseUrl);
        if (!/^https?:\/\//i.test(url) || seen[url]) return;
        if (!/\.(?:m3u8|mp4|webm|mkv)(?:[?#]|$)/i.test(url)) return;
        seen[url] = true;
        list.push({
            url: url,
            type: this.inferType(url),
            quality: this.inferQuality(label || url),
            subtitles: [],
            _headers: {
                "User-Agent": this.userAgent,
                "Referer": referer || baseUrl
            }
        });
    }

    unpackPacker(source) {
        const match = String(source || "").match(/\}\s*\(\s*'([\s\S]*?)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'([\s\S]*?)'\.split\('\|'\)/);
        if (!match) return source;
        let payload = match[1];
        const radix = parseInt(match[2], 10);
        const count = parseInt(match[3], 10);
        const words = match[4].split("|");
        const alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
        const encodeBase = (num, base) => {
            if (num < base) return num < 36 ? num.toString(36) : alphabet.charAt(num);
            return encodeBase(Math.floor(num / base), base) +
                (num % base < 36 ? (num % base).toString(36) : alphabet.charAt(num % base));
        };
        for (let i = count - 1; i >= 0; i--) {
            if (!words[i]) continue;
            const token = encodeBase(i, radix);
            payload = payload.replace(new RegExp("\\b" + token + "\\b", "g"), words[i]);
        }
        return payload;
    }

    async resolveEmbed(url, referer, depth) {
        if (!url || depth > 3) return { videoSources: [], headers: {} };
        if (/\.(?:m3u8|mp4)(?:[?#]|$)/i.test(url)) {
            const direct = [];
            this.addMediaSource(direct, {}, url, url, url, referer);
            return { videoSources: direct, headers: { "Referer": referer || this.mainUrl + "/" } };
        }

        const result = await this.requestText(url, referer);
        let body = result.text;
        body = this.unpackPacker(body);
        const sources = [];
        const seen = {};
        try {
            const $ = LoadDoc(body);
            $("source[src], video[src]").each((index, element) => {
                const sourceUrl = element.attr("src") || "";
                const label = element.attr("label") || element.attr("res") || element.attr("data-res") || "";
                this.addMediaSource(sources, seen, sourceUrl, label, result.url, referer);
            });
            $("video source[src]").each((index, element) => {
                this.addMediaSource(sources, seen, element.attr("src"), element.attr("label"), result.url, referer);
            });
        } catch (error) {}

        const normalized = body.replace(/\\\//g, "/").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
        const mediaPattern = /https?:\/\/[^"'\\\s<>]+?\.(?:m3u8|mp4|webm|mkv)(?:\?[^"'\\\s<>]*)?/gi;
        let mediaMatch;
        while ((mediaMatch = mediaPattern.exec(normalized)) !== null) {
            this.addMediaSource(sources, seen, mediaMatch[0], "", result.url, referer);
        }

        if (sources.length === 0) {
            try {
                const $ = LoadDoc(body);
                const frames = $("iframe[src]");
                const frameSource = frames.first().attr("src") || "";
                if (frameSource) {
                    const next = this.fullUrl(frameSource, result.url);
                    if (next && next !== url) return await this.resolveEmbed(next, result.url, depth + 1);
                }
            } catch (error) {}
        }
        return {
            videoSources: sources,
            headers: {
                "User-Agent": this.userAgent,
                "Referer": referer || result.url
            }
        };
    }

    async findEpisodeServer(episode, server) {
        const episodeUrl = this.fullUrl(episode && (episode.url || episode.id), this.mainUrl + "/");
        const page = await this.requestText(episodeUrl, null);
        const hosters = [];
        try {
            const $ = LoadDoc(page.text);
            $("span.server a").each((index, element) => {
                const raw = element.attr("data-src") || element.attr("href") || element.attr("src") || "";
                if (!raw) return;
                const url = this.fullUrl(raw, page.url);
                const name = this.cleanText(element.text()) || ("Server " + (index + 1));
                if (url && !hosters.some(item => item.url === url)) hosters.push({ url: url, name: name });
            });
        } catch (error) {
            console.warn("[AnimeBlkom] server DOM parse failed: " + this.errorMessage(error));
        }

        if (hosters.length === 0) {
            const frames = [];
            try {
                const $ = LoadDoc(page.text);
                $("iframe[src], source[src], video[src]").each((index, element) => {
                    const raw = element.attr("src") || "";
                    const url = this.fullUrl(raw, page.url);
                    if (url && !frames.some(item => item.url === url)) frames.push({ url: url, name: "Embedded" });
                });
            } catch (error) {}
            for (let i = 0; i < frames.length; i++) hosters.push(frames[i]);
        }

        const allSources = [];
        const seen = {};
        for (let i = 0; i < hosters.length; i++) {
            const hoster = hosters[i];
            try {
                const resolved = await this.resolveEmbed(hoster.url, episodeUrl, 0);
                for (let j = 0; j < resolved.videoSources.length; j++) {
                    const source = resolved.videoSources[j];
                    if (!seen[source.url]) {
                        seen[source.url] = true;
                        source.label = hoster.name + " " + (source.quality || "");
                        allSources.push(source);
                    }
                }
            } catch (error) {
                console.warn("[AnimeBlkom] server " + hoster.name + " failed: " + this.errorMessage(error));
            }
        }

        if (allSources.length === 0) {
            throw new Error("[AnimeBlkom] No playable MP4/HLS source found for " + episodeUrl +
                ". Server links found=" + hosters.length);
        }

        const requestedServer = server && server !== "default" ? server : "default";
        const headers = allSources[0]._headers || {
            "User-Agent": this.userAgent,
            "Referer": episodeUrl
        };
        const videoSources = allSources.map(source => ({
            url: source.url,
            type: source.type,
            quality: source.quality || "auto",
            subtitles: source.subtitles || []
        }));
        console.log("[AnimeBlkom] resolved sources=" + videoSources.length + " hosters=" + hosters.length);
        return { server: requestedServer, headers: headers, videoSources: videoSources };
    }
}