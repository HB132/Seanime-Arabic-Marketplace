/**
 * Anime3rb provider for Seanime.
 * Site: https://anime3rb.com
 *
 * Playback flow:
 *   Anime3rb episode page -> Livewire wire:snapshot video_url
 *   -> video.vid3rb.com/player/... -> var video_sources = [...]
 *
 * Only sources not marked premium by the source page are returned.
 */

const BASE_URL = "https://anime3rb.com";
const PLAYER_HOST = "video.vid3rb.com";
const USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

type Anime3rbSourceItem = {
    src?: string;
    label?: string;
    premium?: boolean | string | number;
};

class Provider {
    private cookies: Record<string, Record<string, string>> = {};

    getSettings(): Settings {
        return {
            episodeServers: ["default"],
            supportsDub: true,
        };
    }

    private hostOf(url: string): string {
        const match = String(url || "").match(/^https?:\/\/([^/:?#]+)/i);
        return match ? match[1].toLowerCase() : "";
    }

    private isAnime3rb(url: string): boolean {
        const host = this.hostOf(url);
        return host === "anime3rb.com" || host.endsWith(".anime3rb.com");
    }

    private cookieHeader(url: string): string {
        const host = this.hostOf(url);
        const jar = this.cookies[host] || {};
        return Object.keys(jar).map((key) => key + "=" + jar[key]).join("; ");
    }

    private saveCookies(url: string, response: FetchResponse): void {
        if (!response.cookies || typeof response.cookies !== "object") return;
        const host = this.hostOf(url);
        if (!host) return;
        if (!this.cookies[host]) this.cookies[host] = {};
        for (const key of Object.keys(response.cookies)) {
            this.cookies[host][key] = response.cookies[key];
        }
    }

    private async request(url: string, referer: string = ""): Promise<FetchResponse> {
        const headers: Record<string, string> = {
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "ar,en-US;q=0.9,en;q=0.8",
        };

        if (this.isAnime3rb(url)) {
            headers["Sec-CH-UA"] = '"Google Chrome";v="120", "Not/A)Brand";v="24", "Chromium";v="120"';
            headers["Sec-CH-UA-Mobile"] = "?0";
            headers["Sec-CH-UA-Platform"] = '"Windows"';
        }

        if (referer) headers["Referer"] = referer;
        const cookie = this.cookieHeader(url);
        if (cookie) headers["Cookie"] = cookie;

        const response = await fetch(url, {
            method: "GET",
            headers,
            timeout: 35,
            redirect: "follow",
        });
        this.saveCookies(url, response);
        return response;
    }

    private absolute(value: string, base: string = BASE_URL): string {
        const raw = String(value || "").trim()
            .replace(/&amp;/g, "&")
            .replace(/\\u0026/g, "&")
            .replace(/\\\//g, "/");
        if (!raw) return "";
        if (/^https?:\/\//i.test(raw)) return raw;
        if (raw.startsWith("//")) return "https:" + raw;
        const originMatch = base.match(/^(https?:\/\/[^/]+)/i);
        const origin = originMatch ? originMatch[1] : BASE_URL;
        if (raw.startsWith("/")) return origin + raw;
        return base.replace(/\/+$/, "") + "/" + raw;
    }

    private isChallenge(html: string): boolean {
        return /cf-browser-verification|Just a moment\.\.\.|Checking your browser|challenge-platform/i.test(html || "");
    }

    private async browserHtml(url: string, referer: string = ""): Promise<string> {
        let browser: any = null;
        try {
            browser = await ChromeDP.newBrowser({
                timeout: 40,
                userAgent: USER_AGENT,
                headless: true,
            });
            if (referer) {
                await browser.navigate(referer);
                await browser.sleep(300);
            }
            await browser.navigate(url);
            await browser.sleep(1200);
            const html = await browser.outerHTML("html");
            if (!html || this.isChallenge(html)) {
                throw new Error("Anime3rb still shows a browser verification page.");
            }
            return html;
        } finally {
            if (browser) {
                try { await browser.close(); } catch (_error) {}
            }
        }
    }

    private async getHtml(url: string, referer: string = ""): Promise<string> {
        const response = await this.request(url, referer);
        const body = response.text();

        if (response.status === 429) {
            throw new Error("Anime3rb is temporarily limiting requests. Wait a minute and try again.");
        }
        if (response.ok && body && !this.isChallenge(body)) return body;

        try {
            return await this.browserHtml(url, referer);
        } catch (browserError) {
            throw new Error(
                "Anime3rb page request failed (HTTP " + response.status + "). Browser fallback: " + String(browserError),
            );
        }
    }

    private pageDoc(html: string): DocSelectionFunction {
        return LoadDoc(String(html || ""));
    }

    private textOf(element: any): string {
        return String(element && element.text ? element.text() : "").replace(/\s+/g, " ").trim();
    }

    private normalizeMediaUrl(value: string): string {
        return String(value || "").trim()
            .replace(/\\\//g, "/")
            .replace(/&amp;/g, "&")
            .replace(/\\u0026/g, "&")
            .replace(/&quot;/g, '"');
    }

    private inferQuality(value: string): string {
        const text = String(value || "").toLowerCase();
        const match = text.match(/(2160|1440|1080|720|480|360)\s*p?/i);
        if (match) return match[1] + "p";
        if (text.indexOf("4k") >= 0 || text.indexOf("uhd") >= 0) return "2160p";
        if (text.indexOf("fhd") >= 0) return "1080p";
        if (text.indexOf("hd") >= 0) return "720p";
        return "auto";
    }

    private inferVideoType(url: string): VideoSourceType {
        if (/\.m3u8(?:[?#]|$)/i.test(url)) return "m3u8";
        return "mp4";
    }

    private normalizeTitle(value: string): string {
        let text = String(value || "").toLowerCase();
        if (typeof text.normalize === "function") {
            text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        }
        return text.replace(/[^a-z0-9\u0600-\u06ff]+/g, " ").replace(/\s+/g, " ").trim();
    }

    private titleScore(a: string, b: string): number {
        const left = this.normalizeTitle(a).split(" ").filter(Boolean);
        const right = this.normalizeTitle(b).split(" ").filter(Boolean);
        if (!left.length || !right.length) return 0;
        const pool = right.slice();
        let hits = 0;
        for (const word of left) {
            const index = pool.indexOf(word);
            if (index >= 0) {
                hits++;
                pool.splice(index, 1);
            }
        }
        return (2 * hits) / (left.length + right.length);
    }

    private parseSearchResults(html: string): SearchResult[] {
        const $ = this.pageDoc(html);
        const results: SearchResult[] = [];
        const seen = new Set<string>();

        $(".title-card").each((_index: number, card: any) => {
            const anchor = card.find("a[href*='/titles/']").first();
            const href = anchor && anchor.length ? anchor.attr("href") || "" : "";
            const heading = card.find("h2.title-name, h2, h3").first();
            let title = this.textOf(heading);
            if (!title && anchor && anchor.length) title = this.textOf(anchor);
            if (!title) title = card.attr("title") || "";
            const url = this.absolute(href);
            if (!url || !title || seen.has(url)) return;

            seen.add(url);
            results.push({
                id: url,
                title: title,
                url: url,
                subOrDub: /\b(dub|dubbed|مدبلج)\b/i.test(title) ? "dub" : "sub",
            });
        });

        if (results.length === 0) {
            $("a[href*='/titles/']").each((_index: number, anchor: any) => {
                const href = anchor.attr("href") || "";
                const url = this.absolute(href);
                const title = this.textOf(anchor);
                if (!url || !title || seen.has(url)) return;
                if (title.length < 2) return;
                seen.add(url);
                results.push({
                    id: url,
                    title: title,
                    url: url,
                    subOrDub: /\b(dub|dubbed|مدبلج)\b/i.test(title) ? "dub" : "sub",
                });
            });
        }

        return results;
    }

    private async searchSite(query: string): Promise<SearchResult[]> {
        const url = BASE_URL + "/search?q=" + encodeURIComponent(query);
        const html = await this.getHtml(url, BASE_URL + "/");
        return this.parseSearchResults(html);
    }

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const query = String(opts && opts.query ? opts.query : "").trim();
        const candidates: string[] = [];
        const add = (value: string) => {
            const title = String(value || "").trim();
            if (title && !candidates.some((item) => item.toLowerCase() === title.toLowerCase())) {
                candidates.push(title);
            }
        };

        add(query);
        if (opts && opts.media) {
            add(opts.media.romajiTitle || "");
            add(opts.media.englishTitle || "");
            if (opts.media.synonyms) {
                for (const synonym of opts.media.synonyms) add(synonym);
            }
        }

        let results: SearchResult[] = [];
        for (const candidate of candidates.slice(0, 3)) {
            results = await this.searchSite(candidate);
            if (results.length > 0) break;
        }

        const titles = candidates.length ? candidates : [query];
        results.sort((a, b) => {
            const score = (item: SearchResult) =>
                Math.max(0, ...titles.map((title) => this.titleScore(item.title, title)));
            return score(b) - score(a);
        });

        if (opts && opts.dub) {
            const dubs = results.filter((item) => item.subOrDub === "dub");
            if (dubs.length) results = dubs.concat(results.filter((item) => item.subOrDub !== "dub"));
        }

        return results.slice(0, 40);
    }

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const animeUrl = this.absolute(id);
        const html = await this.getHtml(animeUrl, BASE_URL + "/");
        const $ = this.pageDoc(html);
        const episodes: EpisodeDetails[] = [];
        const seen = new Set<string>();

        $("a[href*='/episode/']").each((index: number, anchor: any) => {
            const href = anchor.attr("href") || "";
            const url = this.absolute(href, animeUrl);
            if (!url || seen.has(url)) return;

            const numberMatch = url.match(/\/episode\/[^/]+\/(\d+(?:\.\d+)?)/i);
            const text = this.textOf(anchor);
            const number = numberMatch ? parseFloat(numberMatch[1]) : (index + 1);
            const titleNode = anchor.find(".video-data span").first();
            const title = this.textOf(titleNode) || text || "الحلقة " + number;
            seen.add(url);
            episodes.push({
                id: url,
                number: number,
                url: url,
                title: title,
            });
        });

        episodes.sort((a, b) => a.number - b.number);
        return episodes;
    }

    private decodeSnapshot(value: string): string {
        return String(value || "")
            .replace(/&quot;/g, '"')
            .replace(/&#34;/g, '"')
            .replace(/&amp;/g, "&")
            .replace(/\\\//g, "/")
            .replace(/\\"/g, '"')
            .replace(/\\u0026/g, "&");
    }

    private playerUrlFromEpisode(html: string): string {
        const snapshotRegex = /wire:snapshot="([^"]*)"/g;
        let match: RegExpExecArray | null;
        while ((match = snapshotRegex.exec(html)) !== null) {
            const snapshot = this.decodeSnapshot(match[1]);
            const player = snapshot.match(
                /"video_url"\s*:\s*"(https:\/\/video\.vid3rb\.com\/player\/[^"]+)"/i,
            );
            if (player && player[1]) return this.normalizeMediaUrl(player[1]);
        }

        const $ = this.pageDoc(html);
        const frame = $("iframe[src*='video.vid3rb.com/player/']").first();
        if (frame && frame.length) {
            const src = frame.attr("src") || "";
            if (src) return this.absolute(src);
        }

        const fallback = html.match(
            /https?:\\?\/\\?\/video\.vid3rb\.com\\?\/player\\?\/[^"'\\\s]+/i,
        );
        return fallback && fallback[0] ? this.normalizeMediaUrl(fallback[0]) : "";
    }

    private balancedArray(source: string, start: number): string {
        let depth = 0;
        let inString = false;
        for (let i = start; i < source.length; i++) {
            const char = source[i];
            if (inString) {
                if (char === "\\") i++;
                else if (char === '"') inString = false;
                continue;
            }
            if (char === '"') inString = true;
            else if (char === "[") depth++;
            else if (char === "]") {
                depth--;
                if (depth === 0) return source.substring(start, i + 1);
            }
        }
        return "";
    }

    private collectSources(html: string): VideoSource[] {
        const output: VideoSource[] = [];
        const seen = new Set<string>();
        const sourceRegex = /var\s+video_sources\s*=\s*\[/g;
        let match: RegExpExecArray | null;

        while ((match = sourceRegex.exec(html)) !== null) {
            const arrayStart = match.index + match[0].length - 1;
            const raw = this.balancedArray(html, arrayStart);
            if (!raw) continue;

            let items: any;
            try {
                items = JSON.parse(raw);
            } catch (_error) {
                continue;
            }
            if (!Array.isArray(items)) continue;

            for (const item of items as Anime3rbSourceItem[]) {
                if (!item || !item.src) continue;
                const premium = item.premium === true || item.premium === "true" || item.premium === 1;
                if (premium) continue;

                const url = this.normalizeMediaUrl(item.src);
                if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
                seen.add(url);

                const label = String(item.label || this.inferQuality(url) || "MP4");
                output.push({
                    url: url,
                    type: this.inferVideoType(url),
                    quality: this.inferQuality(label),
                    label: label,
                    subtitles: [],
                });
            }
        }

        if (output.length === 0) {
            const directRegex = /https?:\\?\/\\?\/[^"'\\\s<>]+\.m3u8(?:\?[^"'\\\s<>]*)?/gi;
            while ((match = directRegex.exec(html)) !== null) {
                const url = this.normalizeMediaUrl(match[0]);
                if (seen.has(url)) continue;
                seen.add(url);
                output.push({
                    url: url,
                    type: "m3u8",
                    quality: this.inferQuality(url),
                    label: this.inferQuality(url),
                    subtitles: [],
                });
            }
        }

        return output;
    }

    async findEpisodeServer(episode: EpisodeDetails, server: string): Promise<EpisodeServer> {
        const episodeUrl = this.absolute(episode && episode.url ? episode.url : episode.id);
        if (!episodeUrl) throw new Error("Invalid Anime3rb episode URL.");

        const episodeHtml = await this.getHtml(episodeUrl, BASE_URL + "/");
        const playerUrl = this.playerUrlFromEpisode(episodeHtml);
        if (!playerUrl) {
            throw new Error("Anime3rb episode page did not expose a vid3rb player URL. The site structure may have changed or the episode may be premium-only.");
        }

        // The site rate-limits consecutive player requests; leave a short gap before fetching the player page.
        $sleep(600);
        const playerHtml = await this.getHtml(playerUrl, episodeUrl);
        const videoSources = this.collectSources(playerHtml);

        if (videoSources.length === 0) {
            throw new Error("The vid3rb player did not return any public playable sources. Premium-only sources are not included.");
        }

        return {
            server: server || "default",
            headers: {
                "User-Agent": USER_AGENT,
                "Referer": playerUrl,
            },
            videoSources: videoSources,
        };
    }
}

const provider = new Provider();
provider;
