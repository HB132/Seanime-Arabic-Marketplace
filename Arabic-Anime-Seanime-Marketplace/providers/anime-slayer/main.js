class Provider {
    constructor() {
        this.mainUrl = "https://anslayer.com";
        this.apiBase = this.mainUrl + "/anime/public";
        this.otherBase = "https://a-reslayer.com";
        this.apiHeaders = {
            "client-id": "android-app2",
            "client-secret": "7befba6263cc14c90d2f1d6da2c5cf9b251bfbbd",
            "User-Agent": "okhttp/5.3.2",
            "Accept": "application/json, text/plain, */*"
        };
        this.browserHeaders = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,*/*"
        };
    }

    getEpisodeServers() {
        return this.getSettings().episodeServers;
    }

    getSettings() {
        return { episodeServers: ["default"], supportsDub: false };
    }

    async requestText(url, headers, referer) {
        const h = Object.assign({}, headers || {});
        if (referer) h["Referer"] = referer;
        const response = await fetch(url, { method: "GET", headers: h, timeout: 30, redirect: "follow" });
        const body = await response.text();
        if (!response.ok) throw new Error("AnimeSlayer HTTP " + response.status + " for " + url);
        return body;
    }

    async requestJson(url) {
        const body = await this.requestText(url, this.apiHeaders, this.mainUrl + "/");
        try { return JSON.parse(body); } catch (_e) { throw new Error("AnimeSlayer returned invalid JSON."); }
    }

    async search(options) {
        const query = String(options && options.query || "").trim();
        if (!query) return [];
        const request = {
            list_type: "filter",
            just_info: "Yes",
            order: "desc",
            anime_name: query
        };
        const url = this.apiBase + "/animes/get-published-animes?json=" + encodeURIComponent(JSON.stringify(request));
        const data = await this.requestJson(url);
        const list = data && data.response && Array.isArray(data.response.data) ? data.response.data : [];
        return list.map((item) => {
            const id = String(item.anime_id || "");
            const title = String(item.anime_name || "");
            if (!id || !title) return null;
            return {
                id: id,
                title: title,
                url: this.mainUrl + "/anime/" + id,
                subOrDub: "sub"
            };
        }).filter(Boolean);
    }

    normalizeFwParam(raw) {
        let value = String(raw || "").trim();
        try { value = decodeURIComponent(value); } catch (_e) {}
        value = value.replace(/\\\//g, "/");
        const n = value.match(/[?&]n=([^&]+)/);
        if (n) {
            try { return decodeURIComponent(n[1]); } catch (_e) { return n[1]; }
        }
        const slug = value.match(/[?&]f=([^&]+)/);
        const ep = value.match(/[?&]e=([^&]+)/);
        if (slug && ep) return slug[1] + "\\" + ep[1].split("|")[0];
        return value.replace(/^https?:\/\/[^/]+\//i, "");
    }

    episodeToken(ep) {
        const urls = Array.isArray(ep.episode_urls) ? ep.episode_urls : [];
        for (const item of urls) {
            const link = String(item && item.episode_url || "").replace(/\\\//g, "/");
            const n = link.match(/[?&]n=([^&]+)/);
            if (n) return this.normalizeFwParam(n[1]);
        }
        for (const item of urls) {
            const link = String(item && item.episode_url || "").replace(/\\\//g, "/");
            const f = link.match(/[?&]f=([^&]+)/);
            const e = link.match(/[?&]e=([^&]+)/);
            if (f && e) return this.normalizeFwParam("f=" + f[1] + "&e=" + e[1]);
        }
        return "";
    }

    async findEpisodes(id) {
        const animeId = String(id || "").match(/\d+/);
        if (!animeId) throw new Error("Invalid AnimeSlayer anime ID.");
        const url = this.apiBase + "/anime/get-anime-details?anime_id=" + animeId[0];
        const data = await this.requestJson(url);
        const detail = data && data.response ? data.response : {};
        const episodesObj = detail.episodes || {};
        const episodes = Array.isArray(episodesObj.data) ? episodesObj.data : [];
        return episodes.map((ep) => {
            const numberMatch = String(ep.episode_number || "").match(/\d+/);
            const number = numberMatch ? parseInt(numberMatch[0], 10) : 0;
            const token = this.episodeToken(ep);
            if (!token) return null;
            const title = String(ep.episode_name || ("الحلقة " + number));
            return { id: token, number: number, url: token, title: title };
        }).filter(Boolean).sort((a, b) => a.number - b.number);
    }

    isMedia(url) {
        return /\.(m3u8|mp4|mkv|webm)(?:[?#]|$)/i.test(String(url || ""));
    }

    inferType(url) {
        return /\.m3u8(?:[?#]|$)/i.test(url) ? "m3u8" : "mp4";
    }

    inferQuality(value) {
        const m = String(value || "").match(/(2160|1440|1080|720|480|360)\s*p?/i);
        return m ? m[1] + "p" : "auto";
    }

    async extractEmbed(url, referer, depth) {
        if (!url || depth > 3) return [];
        if (this.isMedia(url)) {
            return [{ url: url, type: this.inferType(url), quality: this.inferQuality(url), subtitles: [] }];
        }
        const html = await this.requestText(url, this.browserHeaders, referer);
        const results = [];
        const seen = new Set();
        const add = (value) => {
            const clean = String(value || "").replace(/\\\//g, "/").replace(/&amp;/g, "&").trim();
            if (this.isMedia(clean) && !seen.has(clean)) {
                seen.add(clean);
                results.push({ url: clean, type: this.inferType(clean), quality: this.inferQuality(clean), subtitles: [] });
            }
        };
        const patterns = [
            /(?:file|src|source)\s*[:=]\s*["'](https?:\/\/[^"']+)["']/gi,
            /["'](?:file|src|url)["']\s*:\s*["'](https?:\/\/[^"']+)["']/gi,
            /(https?:\\?\/\\?\/[^"'<> \t\r\n]+?\.(?:m3u8|mp4|mkv|webm)(?:\?[^"'<> \t\r\n]*)?)/gi
        ];
        for (const re of patterns) {
            let match;
            while ((match = re.exec(html)) !== null) add(match[1] || match[0]);
        }
        if (results.length) return results;
        const frame = html.match(/<iframe[^>]+src=["']([^"']+)["']/i);
        if (frame) {
            const next = /^https?:\/\//i.test(frame[1]) ? frame[1] : new URL(frame[1], url).toString();
            if (next !== url) return await this.extractEmbed(next, url, depth + 1);
        }
        return [];
    }

    async findEpisodeServer(episode, server) {
        const token = this.normalizeFwParam(episode && (episode.url || episode.id));
        if (!token) throw new Error("AnimeSlayer episode token is empty.");
        const resolver = this.mainUrl + "/la/public/api/f?n=" + encodeURIComponent(token);
        let body = "";
        try {
            body = await this.requestText(resolver, this.apiHeaders, this.mainUrl + "/");
        } catch (_e) {
            body = await this.requestText(this.otherBase + "/la/public/api/f?n=" + encodeURIComponent(token), this.apiHeaders, this.mainUrl + "/");
        }
        let links;
        try { links = JSON.parse(body); } catch (_e) { throw new Error("AnimeSlayer resolver returned invalid links."); }
        if (!Array.isArray(links) || !links.length) throw new Error("AnimeSlayer did not return any server links for this episode.");
        const sources = [];
        for (const link of links) {
            const value = String(link || "").replace(/\\\//g, "/");
            if (!/^https?:\/\//i.test(value)) continue;
            try {
                const resolved = await this.extractEmbed(value, this.mainUrl + "/", 0);
                sources.push(...resolved);
            } catch (error) {
                console.error("AnimeSlayer host extraction failed: " + String(error));
            }
        }
        const unique = [];
        const seen = new Set();
        for (const source of sources) {
            if (!seen.has(source.url)) { seen.add(source.url); unique.push(source); }
        }
        if (!unique.length) throw new Error("AnimeSlayer links were returned, but no direct MP4/HLS source could be extracted from the selected hosts.");
        return {
            server: server || "default",
            headers: { "User-Agent": this.browserHeaders["User-Agent"], "Referer": this.mainUrl + "/" },
            videoSources: unique
        };
    }
}