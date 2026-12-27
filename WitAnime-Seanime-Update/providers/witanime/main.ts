/**
 * WitAnime provider for Seanime.
 * Updated for https://witanime.site and the current AniSource layout.
 *
 * Important implementation notes:
 * - The site checks the Chromium client-hint version on the /sources request.
 * - The stream/download gate must be requested without a Referer and with redirects
 *   handled manually. Cookies are only sent back to witanime.site.
 * - The site applies a fairly strict request limit, so this provider resolves at most
 *   five source tokens for one episode.
 */

const BASE_URL = "https://witanime.site";
const CHROME_MAJOR = "120";
const USER_AGENT =
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_MAJOR}.0.0.0 Safari/537.36`;
const SEC_CH_UA =
    `"Google Chrome";v="${CHROME_MAJOR}", "Not/A)Brand";v="24", "Chromium";v="${CHROME_MAJOR}"`;
const TOKEN_RE = /^[a-f0-9]{64}$/i;
const MAX_TOKENS_PER_EPISODE = 5;
const MAX_SITE_REQUESTS_PER_MINUTE = 15;
const MAX_EXTRACT_DEPTH = 3;
const VIDEA_STUPID_KEY = "xHb0ZvME5q8CBcoQi6AngerDu3FGO9fkUlwPmLVY_RTzj2hJIS4NasXWKy1td7p";

type WitSource = {
    quality: string;
    label: string;
    token: string;
    version: string;
    lang: string;
    isDownload: boolean;
};

type ResolvedVideo = {
    url: string;
    type: VideoSourceType;
    quality: string;
    subtitles: VideoSubtitle[];
};

class Provider {
    private cookies: Record<string, string> = {};
    private recentSiteRequests: number[] = [];
    private sourceManifestCache: Record<string, { manifest: any; csrf: string; timestamp: number }> = {};

    getSettings(): Settings {
        return {
            episodeServers: ["default"],
            supportsDub: true,
        };
    }

    // ---------------------------------------------------------------- helpers

    private isWitAnimeUrl(url: string): boolean {
        return /^https?:\/\/(?:www\.)?witanime\.site(?::\d+)?(?:\/|$)/i.test(url);
    }

    private cookieHeader(): string {
        return Object.keys(this.cookies)
            .map((key) => `${key}=${this.cookies[key]}`)
            .join("; ");
    }

    private saveCookies(res: FetchResponse, requestUrl: string): void {
        if (!this.isWitAnimeUrl(requestUrl) || !res.cookies) return;
        for (const key of Object.keys(res.cookies)) {
            this.cookies[key] = res.cookies[key];
        }
    }

    private async waitForSiteSlot(url: string): Promise<void> {
        if (!this.isWitAnimeUrl(url)) return;
        let now = Date.now();
        this.recentSiteRequests = this.recentSiteRequests.filter((time) => now - time < 60000);
        if (this.recentSiteRequests.length >= MAX_SITE_REQUESTS_PER_MINUTE) {
            const delay = Math.max(250, 60050 - (now - this.recentSiteRequests[0]));
            $sleep(delay);
            now = Date.now();
            this.recentSiteRequests = this.recentSiteRequests.filter((time) => now - time < 60000);
        }
        this.recentSiteRequests.push(Date.now());
    }

    private async request(url: string, config: any = {}): Promise<FetchResponse> {
        const referer: string | undefined = config.referer;
        const noReferer: boolean = config.noReferer === true;
        const headers: Record<string, string> = {
            "User-Agent": USER_AGENT,
            "Accept-Language": "ar,en-US;q=0.9,en;q=0.8",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        };

        // These client hints deliberately use the same Chrome version as User-Agent.
        // They are required by the current WIT ANIME /sources endpoint.
        if (this.isWitAnimeUrl(url)) {
            headers["Sec-CH-UA"] = SEC_CH_UA;
            headers["Sec-CH-UA-Mobile"] = "?0";
            headers["Sec-CH-UA-Platform"] = '"Windows"';
        }

        if (config.headers) {
            for (const key of Object.keys(config.headers)) headers[key] = config.headers[key];
        }
        if (referer) headers["Referer"] = referer;
        if (noReferer) delete headers["Referer"];

        // Never send the site's session cookies to an external video host.
        if (this.isWitAnimeUrl(url)) {
            const cookie = this.cookieHeader();
            if (cookie) headers["Cookie"] = cookie;
        }

        await this.waitForSiteSlot(url);
        const options: any = {
            method: config.method || "GET",
            headers,
            timeout: config.timeout || 30,
        };
        if (config.body !== undefined) options.body = config.body;
        if (config.redirect) options.redirect = config.redirect;

        const res = await fetch(url, options);
        this.saveCookies(res, url);
        return res;
    }

    private absolute(rawUrl: string, base: string = BASE_URL): string {
        const value = String(rawUrl || "").trim().replace(/&amp;/g, "&").replace(/\\\//g, "/");
        if (!value) return "";
        if (/^https?:\/\//i.test(value)) return value;
        if (value.startsWith("//")) return "https:" + value;
        const origin = (base.match(/^(https?:\/\/[^/]+)/i) || ["", BASE_URL])[1];
        if (value.startsWith("/")) return origin + value;
        const directory = base.substring(0, base.lastIndexOf("/") + 1);
        return directory + value;
    }

    private responseHeader(res: FetchResponse, name: string): string {
        const headers = res.headers || {};
        const lower = name.toLowerCase();
        for (const key of Object.keys(headers)) {
            if (key.toLowerCase() === lower) return String(headers[key] || "");
        }
        return "";
    }

    private statusError(action: string, res: FetchResponse): Error {
        if (res.status === 404 && action.indexOf("sources") >= 0) {
            return new Error(
                "WitAnime returned 404 for its source list. The site may have changed its browser check; try again after updating Seanime/System WebView.",
            );
        }
        if (res.status === 429) {
            return new Error("WitAnime is rate-limiting requests. Wait a minute before trying another episode.");
        }
        return new Error(`WitAnime ${action} failed: HTTP ${res.status} ${res.statusText || ""}`.trim());
    }

    private pageDoc(html: string): DocSelectionFunction {
        return LoadDoc(String(html || ""));
    }

    private textOf(el: any): string {
        return String(el && el.text ? el.text() : "").replace(/\s+/g, " ").trim();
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
        let hits = 0;
        const pool = right.slice();
        for (const word of left) {
            const index = pool.indexOf(word);
            if (index >= 0) {
                hits++;
                pool.splice(index, 1);
            }
        }
        return (2 * hits) / (left.length + right.length);
    }

    private inferQuality(value: string): string {
        const upper = String(value || "").toUpperCase();
        if (/4K|2160/.test(upper)) return "2160p";
        if (/FHD|1080/.test(upper)) return "1080p";
        if (/HD|720/.test(upper)) return "720p";
        if (/SD|480/.test(upper)) return "480p";
        const match = upper.match(/(360|480|720|1080|1440|2160)P?/);
        return match ? `${match[1]}p` : "auto";
    }

    private inferVideoType(url: string): VideoSourceType {
        if (/\.m3u8(?:\?|$)/i.test(url)) return "m3u8";
        if (/\.(?:mp4|mkv|webm)(?:\?|$)/i.test(url)) return "mp4";
        return "unknown";
    }

    private isDirectVideo(url: string): boolean {
        return /\.(?:m3u8|mp4|mkv|webm)(?:\?|$)/i.test(url);
    }

    private subtitleList(html: string): VideoSubtitle[] {
        const $ = this.pageDoc(html);
        const out: VideoSubtitle[] = [];
        $("track[src], track[data-src]").each((_index: number, el: any) => {
            const raw = el.attr("src") || el.attr("data-src") || "";
            if (!raw) return;
            const lang = el.attr("srclang") || el.attr("label") || "ar";
            out.push({
                id: `sub-${out.length}`,
                url: this.absolute(raw),
                language: lang,
                isDefault: el.attr("default") !== undefined || out.length === 0,
            });
        });
        return out;
    }

    private normalizeMediaUrl(raw: string): string {
        let url = String(raw || "").trim();
        url = url.replace(/\\\//g, "/").replace(/&amp;/g, "&").replace(/\\u0026/g, "&");
        url = url.replace(/^\["']|["']\]$/g, "");
        return url;
    }

    // ---------------------------------------------------------------- search

    private async searchSite(query: string, opts: SearchOptions): Promise<SearchResult[]> {
        const url = `${BASE_URL}/search?q=${encodeURIComponent(query)}`;
        const res = await this.request(url, { referer: BASE_URL + "/" });
        if (!res.ok) return [];

        const $ = this.pageDoc(res.text());
        const results: SearchResult[] = [];
        const seen = new Set<string>();
        const format = String(opts.media && opts.media.format ? opts.media.format : "").toUpperCase();
        let cards = $("div[data-preview-card] > a[href]");
        if (!cards || cards.length === 0) cards = $("a[href*='/anime/'], a[href*='/movie/']");

        cards.each((_index: number, el: any) => {
            const href = el.attr("href") || "";
            if (!href) return;
            const fullUrl = this.absolute(href);
            if (seen.has(fullUrl)) return;
            const isMovie = /\/movie\//i.test(fullUrl);
            if (format === "MOVIE" && !isMovie) return;
            if (format !== "MOVIE" && isMovie && opts.media && (opts.media.episodeCount || 0) > 1) return;

            const heading = el.find("h3").first();
            const image = el.find("img").first();
            let title = this.textOf(heading);
            if (!title && image && image.length) title = image.attr("alt") || "";
            if (!title) title = this.textOf(el);
            if (!title) return;

            seen.add(fullUrl);
            results.push({
                id: fullUrl,
                title,
                url: fullUrl,
                subOrDub: /\b(dub|dubbed|مدبلج)\b/i.test(title) ? "dub" : "sub",
            });
        });

        const titles = [opts.query];
        if (opts.media) {
            titles.push(opts.media.romajiTitle || "", opts.media.englishTitle || "");
            if (opts.media.synonyms) titles.push(...opts.media.synonyms);
        }
        results.sort((a, b) => {
            const score = (item: SearchResult) => Math.max(...titles.filter(Boolean).map((t) => this.titleScore(item.title, t)), 0);
            return score(b) - score(a);
        });
        return results.slice(0, 40);
    }

    async search(opts: SearchOptions): Promise<SearchResult[]> {
        const query = String(opts && opts.query ? opts.query : "").trim();
        if (!query) return [];
        const candidates: string[] = [query];
        if (opts.media) {
            [opts.media.romajiTitle, opts.media.englishTitle, ...(opts.media.synonyms || [])].forEach((title) => {
                if (title && !candidates.some((existing) => existing.toLowerCase() === title.toLowerCase())) {
                    candidates.push(title);
                }
            });
        }

        for (const candidate of candidates.slice(0, 3)) {
            const results = await this.searchSite(candidate, opts);
            if (results.length) return results;
        }
        return [];
    }

    // -------------------------------------------------------------- episodes

    async findEpisodes(id: string): Promise<EpisodeDetails[]> {
        const animeUrl = this.absolute(id);
        const res = await this.request(animeUrl, { referer: BASE_URL + "/" });
        if (!res.ok) throw this.statusError("anime page", res);

        const html = res.text();
        const $ = this.pageDoc(html);
        const episodes: EpisodeDetails[] = [];
        const seen = new Set<string>();
        let links = $("div[data-episode-list] a[href*='/watch/']");
        if (!links || links.length === 0) links = $("a[href*='/watch/']");

        links.each((_index: number, el: any) => {
            const href = el.attr("href") || "";
            if (!href) return;
            const episodeUrl = this.absolute(href, animeUrl);
            if (seen.has(episodeUrl)) return;
            const numberMatch = episodeUrl.match(/\/(\d+(?:\.\d+)?)\/?(?:[?#].*)?$/);
            if (!numberMatch) return;
            const number = parseFloat(numberMatch[1]);
            const label = this.textOf(el);
            episodes.push({
                id: episodeUrl,
                number,
                url: episodeUrl,
                title: label || `الحلقة ${numberMatch[1]}`,
            });
            seen.add(episodeUrl);
        });

        if (episodes.length) {
            episodes.sort((a, b) => a.number - b.number);
            return episodes;
        }

        // Movies have one watch link rather than an episode list.
        const movie = $("a[href*='/watch/movie/']").first();
        if (movie && movie.length) {
            const href = movie.attr("href") || "";
            if (href) {
                const movieUrl = this.absolute(href, animeUrl);
                return [{ id: movieUrl, number: 1, url: movieUrl, title: "فيلم" }];
            }
        }
        return [];
    }

    // ----------------------------------------------------------- source list

    private async fetchSourceManifest(watchUrl: string): Promise<{ manifest: any; csrf: string }> {
        const cached = this.sourceManifestCache[watchUrl];
        if (cached && Date.now() - cached.timestamp < 45000) {
            return { manifest: cached.manifest, csrf: cached.csrf };
        }
        const page = await this.request(watchUrl, { referer: BASE_URL + "/" });
        if (!page.ok) throw this.statusError("episode page", page);
        const html = page.text();
        const $ = this.pageDoc(html);
        const csrfElement = $("meta[name='csrf-token']").first();
        const csrf = csrfElement && csrfElement.length ? String(csrfElement.attr("content") || "") : "";
        if (!csrf) throw new Error("WitAnime episode page did not contain a CSRF token.");

        const sourceMatch = html.match(/sourcesUrl\s*:\s*['"]([^'"]+)['"]/i);
        const rawSourceUrl = sourceMatch ? sourceMatch[1].replace(/\\\//g, "/") : watchUrl.replace(/\/+$/, "") + "/sources";
        const sourcesUrl = this.absolute(rawSourceUrl, watchUrl);
        if (!this.isWitAnimeUrl(sourcesUrl)) {
            throw new Error("WitAnime returned a source endpoint outside its own domain; request stopped for session safety.");
        }

        const response = await this.request(sourcesUrl, {
            method: "POST",
            body: "",
            referer: watchUrl,
            headers: {
                "X-CSRF-TOKEN": csrf,
                "Accept": "application/json, text/plain, */*",
                "Origin": BASE_URL,
                "X-Requested-With": "XMLHttpRequest",
                "Sec-Fetch-Dest": "empty",
                "Sec-Fetch-Mode": "cors",
                "Sec-Fetch-Site": "same-origin",
            },
        });
        if (!response.ok) throw this.statusError("sources endpoint", response);

        let manifest: any;
        try {
            manifest = JSON.parse(response.text());
        } catch (_error) {
            throw new Error("WitAnime returned an unreadable source manifest.");
        }
        this.sourceManifestCache[watchUrl] = { manifest, csrf, timestamp: Date.now() };
        return { manifest, csrf };
    }

    private collectSources(manifest: any): WitSource[] {
        const sources: WitSource[] = [];
        const collect = (groups: any, isDownload: boolean) => {
            if (!groups || typeof groups !== "object") return;
            for (const quality of Object.keys(groups)) {
                const list = groups[quality];
                if (!Array.isArray(list)) continue;
                for (const item of list) {
                    if (!item || !TOKEN_RE.test(String(item.token || ""))) continue;
                    const label = String(item.label || "Server").trim();
                    if (["linkbox", "transfer", "transfer.it"].indexOf(label.toLowerCase()) >= 0) continue;
                    sources.push({
                        quality,
                        label,
                        token: String(item.token),
                        version: String(item.version || "sub"),
                        lang: String(item.lang || "jp"),
                        isDownload,
                    });
                }
            }
        };

        // The current site returns players/downloads. Keep aliases for deployments
        // that expose the same values as streams/files.
        collect(manifest.players || manifest.streams, false);
        collect(manifest.downloads || manifest.files, true);
        return sources;
    }

    // --------------------------------------------------------- stream gates

    private async resolveGate(source: WitSource, watchUrl: string, csrf: string): Promise<string> {
        const kind = source.isDownload ? "download" : "stream";
        const unlockUrl = `${BASE_URL}/watch/${kind}-source/${source.token}`;
        const unlock = await this.request(unlockUrl, {
            method: "POST",
            body: "",
            referer: watchUrl,
            headers: {
                "X-CSRF-TOKEN": csrf,
                "Accept": "application/json, text/plain, */*",
                "Origin": BASE_URL,
                "X-Requested-With": "XMLHttpRequest",
                "Sec-Fetch-Dest": "empty",
                "Sec-Fetch-Mode": "cors",
                "Sec-Fetch-Site": "same-origin",
            },
        });
        if (!unlock.ok) throw this.statusError("source token unlock", unlock);

        let gateUrl = `${BASE_URL}/watch/${kind}-gate/${source.token}`;
        const gateHeaders: Record<string, string> = {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Sec-Fetch-Dest": source.isDownload ? "document" : "iframe",
            "Sec-Fetch-Mode": "navigate",
            "Sec-Fetch-Site": "same-origin",
            "Upgrade-Insecure-Requests": "1",
        };

        // The gate intentionally does not receive a Referer. Read redirects manually so
        // the WIT ANIME cookies are never forwarded to a third-party host.
        for (let hop = 0; hop < 4; hop++) {
            const gate = await this.request(gateUrl, {
                redirect: "manual",
                noReferer: true,
                headers: gateHeaders,
            });
            const location = this.responseHeader(gate, "location");
            if (location) {
                const nextUrl = this.absolute(location, gateUrl);
                if (!this.isWitAnimeUrl(nextUrl)) return nextUrl;
                gateUrl = nextUrl;
                continue;
            }
            if (!gate.ok) throw this.statusError("stream gate", gate);
            const html = gate.text();
            const embed = this.extractEmbedUrl(html, gateUrl);
            if (embed) return embed;
        }
        throw new Error(`WitAnime did not provide a playable link for ${source.label}.`);
    }

    private extractEmbedUrl(html: string, pageUrl: string): string {
        const $ = this.pageDoc(html);
        const frame = $("iframe[src], iframe[data-src]").first();
        if (frame && frame.length) {
            const src = frame.attr("src") || frame.attr("data-src") || "";
            if (src && !src.startsWith("about:")) return this.absolute(src, pageUrl);
        }
        const video = $("video[src], source[src]").first();
        if (video && video.length) {
            const src = video.attr("src") || "";
            if (src) return this.absolute(src, pageUrl);
        }
        const patterns = [
            /(?:url|embedUrl|playerUrl)\s*[:=]\s*['"]([^'"]+)['"]/i,
            /(?:iframe|video)\s*\.\s*src\s*=\s*['"]([^'"]+)['"]/i,
        ];
        for (const pattern of patterns) {
            const match = html.match(pattern);
            if (match && match[1]) return this.absolute(match[1], pageUrl);
        }
        return "";
    }

    // ------------------------------------------------------------ extractors

    private serverPriority(label: string): number {
        const name = String(label || "").toLowerCase();
        if (name.indexOf("videas") >= 0) return 1;
        if (name.indexOf("videa") >= 0) return 0;
        if (name.indexOf("dotplay") >= 0) return 2;
        if (name.indexOf("yonaplay") >= 0) return 3;
        if (name.indexOf("mail.ru") >= 0) return 4;
        return 10;
    }


    async findEpisodeServer(episode: EpisodeDetails, server: string): Promise<EpisodeServer> {
        try {
            return await this.findEpisodeServerDirect(episode, server);
        } catch (directError) {
            const directMessage = String(directError || "unknown direct playback error");
            if (/rate-limit|HTTP 429/i.test(directMessage)) throw directError;
            console.error("WitAnime: direct playback failed; trying ChromeDP fallback: " + directMessage);
            try {
                return await this.findEpisodeServerWithChrome(episode, server);
            } catch (browserError) {
                const browserMessage = String(browserError || "unknown browser fallback error");
                console.error("WitAnime: ChromeDP fallback failed: " + browserMessage);
                throw new Error("Direct playback failed (" + directMessage + "). Browser fallback failed (" + browserMessage + ").");
            }
        }
    }

    private async findEpisodeServerWithChrome(episode: EpisodeDetails, server: string): Promise<EpisodeServer> {
        const watchUrl = this.absolute(episode && episode.url ? episode.url : episode.id);
        if (!watchUrl) throw new Error("Invalid WitAnime episode URL.");
        let browser: ChromeBrowser | null = null;
        let gateStarted = false;
        let captureMedia = false;
        let externalHoster = "";
        const capturedMedia: string[] = [];

        try {
            browser = await ChromeDP.newBrowser({
                timeout: 45,
                userAgent: USER_AGENT,
                headless: true,
            });

            browser.listenTarget((event: any) => {
                if (gateStarted && event && event.method === "Page.frameNavigated") {
                    const frame = event.params && event.params.frame;
                    const frameUrl = frame && frame.url ? String(frame.url) : "";
                    if (frameUrl.indexOf("http") === 0 && !this.isWitAnimeUrl(frameUrl) && !/^https?:\/\/(www\.)?(google|doubleclick|googlesyndication)\./i.test(frameUrl)) {
                        externalHoster = frameUrl;
                    }
                }
                if (captureMedia && event && event.method === "Network.requestWillBeSent") {
                    const request = event.params && event.params.request;
                    const requestUrl = request && request.url ? String(request.url) : "";
                    if (requestUrl && /\.(?:m3u8|mp4|mkv|webm)(?:[?#]|$)/i.test(requestUrl)) {
                        if (capturedMedia.indexOf(requestUrl) < 0) capturedMedia.push(requestUrl);
                    }
                }
            });

            await browser.executeCDP("Page.enable", {});
            await browser.executeCDP("Network.enable", {});
            await browser.navigate(watchUrl);
            await browser.sleep(1200);

            const pageScript = "(() => {" +
                "const status = document.documentElement && document.documentElement.dataset ? document.documentElement.dataset.status : '';" +
                "if (status) return JSON.stringify({ error: 'WitAnime refused the episode page (' + status + ')' });" +
                "const player = document.querySelector('[x-data^=\\"watchPlayer(\\"]');" +
                "if (!player || !window.Alpine || !player._x_dataStack) return '';" +
                "const data = window.Alpine.$data(player);" +
                "if (!data.sourcesLoaded) return '';" +
                "if (data.sourcesError) return JSON.stringify({ error: 'WitAnime refused the server list in the browser' });" +
                "const csrf = document.querySelector('meta[name=\\"csrf-token\\"]');" +
                "return JSON.stringify({ manifest: { players: data.players || {}, downloads: data.downloads || {} }, csrf: csrf ? (csrf.content || '') : '' });" +
                "})()";

            let pageInfo: any = null;
            for (let i = 0; i < 120; i++) {
                const raw = await browser.evaluate(pageScript);
                if (raw) {
                    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
                    if (parsed && parsed.error) throw new Error(String(parsed.error));
                    if (parsed && parsed.manifest && parsed.csrf) {
                        pageInfo = parsed;
                        break;
                    }
                }
                await browser.sleep(250);
            }
            if (!pageInfo) {
                throw new Error("Chrome could not read WitAnime's player data. Check that Seanime's ChromeDP support and Google Chrome are available.");
            }

            let sources = this.collectSources(pageInfo.manifest);
            sources.sort((a, b) => {
                const aDub = a.version === "dub" ? 1 : 0;
                const bDub = b.version === "dub" ? 1 : 0;
                const aLang = a.lang === "jp" ? 0 : 1;
                const bLang = b.lang === "jp" ? 0 : 1;
                const aDownload = a.isDownload ? 1 : 0;
                const bDownload = b.isDownload ? 1 : 0;
                return aDownload - bDownload ||
                    this.serverPriority(a.label) - this.serverPriority(b.label) ||
                    aDub - bDub || aLang - bLang;
            });

            const requested = String(server || "default").toLowerCase();
            if (requested === "default") {
                const preferred = sources.find((item) => !item.isDownload) || sources[0];
                sources = preferred ? [preferred] : [];
            } else {
                const matching = sources.filter((item) => {
                    const label = item.label.toLowerCase();
                    if (requested === "videa") return label === "videa";
                    if (requested === "videas") return label === "videas";
                    return label.indexOf(requested) >= 0;
                });
                sources = matching.length ? [matching[0]] : [];
            }
            const source = sources[0];
            if (!source) throw new Error("Chrome loaded the episode page, but WitAnime returned no supported server.");

            const kind = source.isDownload ? "download" : "stream";
            const unlockUrl = BASE_URL + "/watch/" + kind + "-source/" + source.token;
            const gateUrl = BASE_URL + "/watch/" + kind + "-gate/" + source.token;
            gateStarted = true;
            const unlockScript = "(function() {" +
                "window.__witGateStatus = 'pending';" +
                "fetch(" + JSON.stringify(unlockUrl) + ", { method: 'POST', headers: { Accept: 'application/json', 'X-CSRF-TOKEN': " + JSON.stringify(pageInfo.csrf) + " } })" +
                ".then(function(response) {" +
                "if (!response.ok) { window.__witGateStatus = 'error:' + response.status; return; }" +
                (source.isDownload
                    ? "window.__witGateStatus = 'opened'; window.location.href = " + JSON.stringify(gateUrl) + ";"
                    : "var frame = document.createElement('iframe'); frame.id = '__wit_gate_frame'; frame.referrerPolicy = 'no-referrer'; frame.src = " + JSON.stringify(gateUrl) + "; document.body.appendChild(frame); window.__witGateStatus = 'opened';") +
                "}).catch(function(error) { window.__witGateStatus = 'error:' + error.message; });" +
                "return 'started';" +
                "})()";
            await browser.evaluate(unlockScript);

            let gateError = "";
            for (let i = 0; i < 120 && !externalHoster; i++) {
                const raw = await browser.evaluate("JSON.stringify({ status: window.__witGateStatus || '' })");
                if (raw) {
                    const state = typeof raw === "string" ? JSON.parse(raw) : raw;
                    const status = state && state.status ? String(state.status) : "";
                    if (status.indexOf("error:") === 0) {
                        gateError = status.substring(6);
                        break;
                    }
                }
                await browser.sleep(250);
            }
            if (!externalHoster) {
                throw new Error(gateError
                    ? "WitAnime rejected the server unlock (" + gateError + ")."
                    : "WitAnime did not redirect the server gate to a video host.");
            }

            let resolved: ResolvedVideo[] = [];
            try {
                resolved = await this.resolveEmbed(externalHoster, watchUrl, 0);
            } catch (error) {
                console.error("WitAnime: direct host extractor failed after ChromeDP redirect: " + String(error));
            }

            if (!resolved.length && !this.isDirectVideo(externalHoster)) {
                captureMedia = true;
                const candidates: string[] = [externalHoster];
                await browser.navigate(externalHoster);
                await browser.sleep(6500);

                for (let attempt = 0; attempt < 3; attempt++) {
                    const mediaScript = "(() => {" +
                        "const urls = [];" +
                        "document.querySelectorAll('video, source').forEach(function(element) { const value = element.currentSrc || element.src || element.getAttribute('src') || ''; if (value) urls.push(value); });" +
                        "performance.getEntriesByType('resource').forEach(function(entry) { if (entry && entry.name) urls.push(entry.name); });" +
                        "const frames = Array.from(document.querySelectorAll('iframe[src]')).map(function(frame) { return frame.src; });" +
                        "return JSON.stringify({ urls: Array.from(new Set(urls)), frames: frames });" +
                        "})()";
                    const raw = await browser.evaluate(mediaScript);
                    const data = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
                    const urls = (data && Array.isArray(data.urls) ? data.urls : []).concat(capturedMedia);
                    const mediaSeen = new Set<string>();
                    for (const candidate of urls) {
                        const mediaUrl = this.normalizeMediaUrl(String(candidate || ""));
                        if (this.isDirectVideo(mediaUrl) && !mediaSeen.has(mediaUrl)) {
                            mediaSeen.add(mediaUrl);
                            resolved.push({
                                url: mediaUrl,
                                type: this.inferVideoType(mediaUrl),
                                quality: this.inferQuality(mediaUrl),
                                subtitles: [],
                            });
                        }
                    }
                    if (resolved.length) break;

                    const frameUrls = data && Array.isArray(data.frames) ? data.frames : [];
                    const nextFrame = frameUrls.find((value: string) =>
                        /^https?:\/\//i.test(String(value || "")) &&
                        !this.isWitAnimeUrl(String(value)) &&
                        candidates.indexOf(String(value)) < 0
                    );
                    if (!nextFrame || attempt === 2) break;
                    candidates.push(String(nextFrame));
                    await browser.navigate(String(nextFrame));
                    await browser.sleep(5000);
                }
            }

            if (!resolved.length) {
                throw new Error("The browser reached " + externalHoster + " but could not find a direct MP4 or HLS stream on that host.");
            }

            const videoSources: VideoSource[] = resolved.map((video) => ({
                url: video.url,
                type: video.type,
                quality: video.quality,
                label: source.label + " - " + source.quality,
                subtitles: video.subtitles || [],
            } as VideoSource));

            return {
                server: server || "default",
                headers: { "User-Agent": USER_AGENT, "Referer": externalHoster },
                videoSources,
            };
        } catch (error) {
            const message = String(error || "unknown browser error");
            if (/ChromeDP|Chrome could|browser/i.test(message)) {
                throw new Error("ChromeDP fallback: " + message);
            }
            throw error;
        } finally {
            if (browser) {
                try { await browser.close(); } catch (_error) {}
            }
        }
    }

    private async findEpisodeServerDirect(episode: EpisodeDetails, server: string): Promise<EpisodeServer> {
        const watchUrl = this.absolute(episode && episode.url ? episode.url : episode.id);
        if (!watchUrl) throw new Error("Invalid WitAnime episode URL.");

        const { manifest, csrf } = await this.fetchSourceManifest(watchUrl);
        let sources = this.collectSources(manifest);
        const requested = String(server || "default").toLowerCase();

        // Seanime calls this method once for each server configured by the provider.
        // Resolve only the requested host, not every host for each call.
        sources.sort((a, b) => {
            const aDub = a.version === "dub" ? 1 : 0;
            const bDub = b.version === "dub" ? 1 : 0;
            const aLang = a.lang === "jp" ? 0 : 1;
            const bLang = b.lang === "jp" ? 0 : 1;
            const aDownload = a.isDownload ? 1 : 0;
            const bDownload = b.isDownload ? 1 : 0;
            const aHost = this.serverPriority(a.label);
            const bHost = this.serverPriority(b.label);
            return aDownload - bDownload || aHost - bHost || aDub - bDub || aLang - bLang;
        });

        if (requested === "default") {
            const preferred = sources.find((item) => !item.isDownload) || sources[0];
            sources = preferred ? [preferred] : [];
        } else {
            const matching = sources.filter((item) => {
                const label = item.label.toLowerCase();
                if (requested === "videa") return label === "videa";
                if (requested === "videas") return label === "videas";
                return label.indexOf(requested) >= 0;
            });
            sources = matching.length ? [matching[0]] : [];
        }
        if (!sources.length) throw new Error("WitAnime returned no playable servers for this episode.");

        const videoSources: VideoSource[] = [];
        for (const source of sources) {
            try {
                const embed = await this.resolveGate(source, watchUrl, csrf);
                const resolved = await this.resolveEmbed(embed, watchUrl, 0);
                for (const video of resolved) {
                    videoSources.push({
                        url: video.url,
                        type: video.type,
                        quality: video.quality === "auto" ? this.inferQuality(source.quality) : video.quality,
                        label: `${source.label} - ${source.quality}${source.version === "dub" ? " (مدبلج)" : ""}`,
                        subtitles: video.subtitles || [],
                    } as VideoSource);
                }
            } catch (error) {
                // A single dead server should not prevent the next one from being tried.
                console.error(`WitAnime: ${source.label} failed: ${String(error)}`);
            }
        }

        if (!videoSources.length) {
            throw new Error("The server list loaded, but none of the available hosts returned a direct video link. Try another episode/server or update the extension.");
        }

        return {
            server: server || "default",
            headers: { "User-Agent": USER_AGENT, "Referer": watchUrl },
            videoSources,
        };
    }

    private async resolveEmbed(url: string, referer: string, depth: number): Promise<ResolvedVideo[]> {
        if (!url || depth > MAX_EXTRACT_DEPTH) return [];
        if (this.isDirectVideo(url)) {
            return [{ url, type: this.inferVideoType(url), quality: this.inferQuality(url), subtitles: [] }];
        }

        const host = (url.match(/^https?:\/\/([^/?#]+)/i) || ["", ""])[1].toLowerCase();
        if (host.indexOf("videa.hu") >= 0 || host.indexOf("videakid.hu") >= 0) {
            const special = await this.resolveVidea(url);
            if (special.length) return special;
        }
        if (host.indexOf("videas.") >= 0) {
            const special = await this.resolveVideas(url);
            if (special.length) return special;
        }
        if (host.indexOf("dotplay") >= 0) {
            const special = await this.resolveDotplay(url);
            if (special.length) return special;
        }
        if (host.indexOf("my.mail.ru") >= 0 || host.indexOf("mail.ru") >= 0) {
            const special = await this.resolveMailRu(url);
            if (special.length) return special;
        }
        if (host.indexOf("yonaplay") >= 0) {
            const selected = await this.resolveYonaplay(url, referer, depth);
            if (selected.length) return selected;
        }

        const res = await this.request(url, {
            referer,
            headers: { "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" },
        });
        if (!res.ok) return [];
        const html = res.text().replace(/\\\//g, "/").replace(/&amp;/g, "&");
        const subtitles = this.subtitleList(html);
        const out: ResolvedVideo[] = [];
        const seen = new Set<string>();

        const add = (raw: string, quality: string = "auto") => {
            const mediaUrl = this.normalizeMediaUrl(raw);
            if (!/^https?:\/\//i.test(mediaUrl) || !this.isDirectVideo(mediaUrl) || seen.has(mediaUrl)) return;
            seen.add(mediaUrl);
            out.push({
                url: mediaUrl,
                type: this.inferVideoType(mediaUrl),
                quality: quality === "auto" ? this.inferQuality(mediaUrl) : quality,
                subtitles,
            });
        };

        // Standard HTML5 sources and common player config fields.
        const $ = this.pageDoc(html);
        $("video[src], source[src], source[data-src]").each((_index: number, el: any) => {
            add(el.attr("src") || el.attr("data-src") || "");
        });
        const urlRegex = /https?:\\?\/\\?\/[^\s"'<>\\]+?\.(?:m3u8|mp4|mkv|webm)(?:\?[^\s"'<>\\]*)?/gi;
        let match: RegExpExecArray | null;
        while ((match = urlRegex.exec(html)) !== null) add(match[0]);
        const fileRegex = /(?:file|src|url)\s*[:=]\s*['"]([^'"]+)['"]/gi;
        while ((match = fileRegex.exec(html)) !== null) add(match[1]);

        // StreamTape exposes the final path in robotlink after a short client-side join.
        if (!out.length && /streamtape\./i.test(host)) {
            const st = html.match(/getElementById\(['"]robotlink['"]\)\.innerHTML\s*=\s*['"]([^'"]+)['"]\s*\+\s*\(['"]([^'"]+)['"]\)\.substring\((\d+)\)/i);
            if (st) add("https:" + st[1] + st[2].substring(parseInt(st[3], 10)), "720p");
        }
        if (out.length) return out;

        // Last resort: follow a nested player iframe, with a hard recursion limit.
        const iframe = $("iframe[src], iframe[data-src]").first();
        if (iframe && iframe.length) {
            const nested = iframe.attr("src") || iframe.attr("data-src") || "";
            if (nested) {
                const nestedUrl = this.absolute(nested, url);
                if (nestedUrl !== url) return this.resolveEmbed(nestedUrl, url, depth + 1);
            }
        }
        return [];
    }

    private async resolveYonaplay(url: string, referer: string, depth: number): Promise<ResolvedVideo[]> {
        const res = await this.request(url, { referer });
        if (!res.ok) return [];
        const $ = this.pageDoc(res.text());
        const embeds: string[] = [];
        $(".OD li[onclick], li[onclick]").each((_index: number, el: any) => {
            const onclick = String(el.attr("onclick") || "");
            const match = onclick.match(/go_to_player\(['"]([^'"]+)['"]\)/i);
            if (match && match[1]) {
                const embed = this.absolute(match[1], url);
                if (embeds.indexOf(embed) < 0) embeds.push(embed);
            }
        });
        for (const embed of embeds) {
            const videos = await this.resolveEmbed(embed, url, depth + 1);
            if (videos.length) return videos;
        }
        return [];
    }

    /** Videa.hu player: decode its nonce-based XML response. */
    private async resolveVidea(embedUrl: string): Promise<ResolvedVideo[]> {
        let playerUrl = embedUrl;
        let playerHtml = "";
        const page = await this.request(embedUrl, { referer: BASE_URL + "/" });
        if (!page.ok) return [];
        playerHtml = page.text();

        if (!/\/player(?:\?|\/|$)/i.test(embedUrl)) {
            const frame = this.pageDoc(playerHtml)("iframe[src]").first();
            const src = frame && frame.length ? frame.attr("src") || "" : "";
            if (!src) return [];
            playerUrl = this.absolute(src, embedUrl);
            const playerPage = await this.request(playerUrl, { referer: embedUrl });
            if (!playerPage.ok) return [];
            playerHtml = playerPage.text();
        }

        const nonceMatch = playerHtml.match(/_xt\s*=\s*["']([^"']+)["']/i);
        if (!nonceMatch || nonceMatch[1].length < 64) return [];
        const nonce = nonceMatch[1];
        const left = nonce.substring(0, 32);
        const right = nonce.substring(32);
        if (!right.length) return [];

        // The nonce index wraps around. Clamping it corrupts the decryption key.
        let extracted = "";
        for (let i = 0; i < 32; i++) {
            const keyIndex = VIDEA_STUPID_KEY.indexOf(left.charAt(i));
            const sourceIndex = i - (keyIndex - 31);
            const wrappedIndex = ((sourceIndex % right.length) + right.length) % right.length;
            extracted += right.charAt(wrappedIndex);
        }

        const seed = this.randomAlphaNumeric(8);
        const paramT = extracted.substring(0, 16);
        const keyPart = extracted.substring(16);
        const idMatch = playerUrl.match(/[?&](v|f)=([^&]+)/i);
        if (!idMatch) return [];
        const xmlUrl = "https://videa.hu/player/xml?platform=desktop&_s=" +
            encodeURIComponent(seed) + "&_t=" + encodeURIComponent(paramT) +
            "&" + idMatch[1] + "=" + encodeURIComponent(idMatch[2]);

        const xml = await this.request(xmlUrl, {
            referer: playerUrl,
            headers: { "Origin": "https://videa.hu", "Accept": "application/xml,text/xml,*/*" },
        });
        if (!xml.ok) return [];

        let body = xml.text();
        const xs = this.responseHeader(xml, "x-videa-xs");
        if (body.trim().indexOf("<") !== 0) {
            if (!xs) return [];
            try {
                body = this.rc4(this.base64Bytes(body.trim()), keyPart + seed + xs);
            } catch (_error) {
                return [];
            }
        }

        const $xml = this.pageDoc(body);
        const out: ResolvedVideo[] = [];
        $xml("video_source").each((_index: number, el: any) => {
            const qualityName = el.attr("name") || "auto";
            const expiry = el.attr("exp") || "";
            let mediaUrl = this.textOf(el);
            if (mediaUrl.startsWith("//")) mediaUrl = "https:" + mediaUrl;
            if (!/^https?:\/\//i.test(mediaUrl)) return;
            const hash = this.textOf($xml("hash_value_" + qualityName).first());
            if (hash && expiry) mediaUrl += (mediaUrl.indexOf("?") >= 0 ? "&" : "?") + "md5=" + hash + "&expires=" + expiry;
            out.push({ url: mediaUrl, type: "mp4", quality: this.inferQuality(qualityName), subtitles: [] });
        });
        return out;
    }

    /** Videas exposes an HLS URL through its visitor API. */
    private async resolveVideas(embedUrl: string): Promise<ResolvedVideo[]> {
        const hostMatch = embedUrl.match(/^(https?:\/\/[^/]+)/i);
        if (!hostMatch) return [];
        const origin = hostMatch[1];
        const segments = embedUrl.split("#")[0].split("?")[0].split("/").filter(Boolean);
        const id = segments.length ? segments[segments.length - 1] : "";
        if (!id || id.toLowerCase() === "media") return [];

        const apiHeaders = {
            "Accept": "application/json",
            "Referer": embedUrl,
            "Origin": origin,
            "Content-Type": "application/json",
        };
        const infoRes = await this.request(origin + "/api/visitor/embed/" + encodeURIComponent(id) + "/", {
            referer: embedUrl, headers: apiHeaders,
        });
        if (!infoRes.ok) return [];

        let info: any;
        try { info = JSON.parse(infoRes.text()); } catch (_error) { return []; }
        const assetId = info && info.items && info.items[0] && info.items[0].asset
            ? info.items[0].asset.uid : (info ? info.uid : "");
        const playbackToken = info ? info.playback_token : "";
        if (!assetId || !playbackToken) return [];

        const playbackRes = await this.request(origin + "/api/visitor/playback/info/", {
            method: "POST",
            body: JSON.stringify({
                asset_id: assetId,
                playback_token: playbackToken,
                session_id: info.session_id || null,
            }),
            referer: embedUrl,
            headers: apiHeaders,
        });
        if (!playbackRes.ok) return [];

        let playback: any;
        try { playback = JSON.parse(playbackRes.text()); } catch (_error) { return []; }
        const rawPlaylist = playback && playback.hls_url ? playback.hls_url.url : "";
        if (!rawPlaylist) return [];
        return [{
            url: this.absolute(rawPlaylist, origin + "/"),
            type: "m3u8",
            quality: "auto",
            subtitles: [],
        }];
    }

    /** Dotplay stores its media URL as base64 in a small JSON endpoint. */
    private async resolveDotplay(embedUrl: string): Promise<ResolvedVideo[]> {
        const hostMatch = embedUrl.match(/^(https?:\/\/[^/]+)/i);
        if (!hostMatch) return [];
        const origin = hostMatch[1];
        const pathOnly = embedUrl.split("#")[0].split("?")[0].replace(/\/+$/, "");
        const code = pathOnly.substring(pathOnly.lastIndexOf("/") + 1);
        if (!code) return [];

        const response = await this.request(origin + "/api.php?code=" + encodeURIComponent(code), {
            referer: embedUrl,
            headers: { "Accept": "application/json" },
        });
        if (!response.ok) return [];

        let data: any;
        try { data = JSON.parse(response.text()); } catch (_error) { return []; }
        const encoded = data && data.video_url ? String(data.video_url) : "";
        if (!encoded) return [];

        let decoded = "";
        try {
            decoded = this.base64Bytes(encoded).map((byte) => String.fromCharCode(byte)).join("");
        } catch (_error) {
            return [];
        }
        const mediaUrl = decoded.split("|")[0].trim();
        if (!mediaUrl.startsWith("http://") && !mediaUrl.startsWith("https://")) return [];
        return [{
            url: mediaUrl,
            type: this.inferVideoType(mediaUrl),
            quality: this.inferQuality(mediaUrl),
            subtitles: [],
        }];
    }

    private async resolveMailRu(embedUrl: string): Promise<ResolvedVideo[]> {
        const match = embedUrl.match(/video\/embed\/([^/?#]+)/i);
        if (!match) return [];
        const response = await this.request(`https://my.mail.ru/+/video/meta/${match[1]}`, { referer: embedUrl });
        if (!response.ok) return [];
        let data: any;
        try { data = JSON.parse(response.text()); } catch (_error) { return []; }
        const key = response.cookies && response.cookies["video_key"] ? response.cookies["video_key"] : "";
        const videos: ResolvedVideo[] = [];
        for (const item of (data && data.videos) || []) {
            if (!item || !item.url) continue;
            let mediaUrl = String(item.url);
            if (mediaUrl.startsWith("//")) mediaUrl = "https:" + mediaUrl;
            if (key) mediaUrl += (mediaUrl.indexOf("?") >= 0 ? "&" : "?") + "video_key=" + key;
            videos.push({ url: mediaUrl, type: this.inferVideoType(mediaUrl), quality: this.inferQuality(item.key || mediaUrl), subtitles: [] });
        }
        return videos;
    }

    private randomAlphaNumeric(length: number): string {
        const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        let output = "";
        for (let i = 0; i < length; i++) output += chars.charAt(Math.floor(Math.random() * chars.length));
        return output;
    }

    private base64Bytes(input: string): number[] {
        const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        const clean = input.replace(/[^A-Za-z0-9+/=]/g, "");
        const bytes: number[] = [];
        for (let i = 0; i < clean.length; i += 4) {
            const a = chars.indexOf(clean.charAt(i));
            const b = chars.indexOf(clean.charAt(i + 1));
            const c = chars.indexOf(clean.charAt(i + 2));
            const d = chars.indexOf(clean.charAt(i + 3));
            bytes.push((a << 2) | (b >> 4));
            if (c >= 0) bytes.push(((b & 15) << 4) | (c >> 2));
            if (d >= 0) bytes.push(((c & 3) << 6) | d);
        }
        return bytes;
    }

    private rc4(data: number[], key: string): string {
        if (!key) throw new Error("Missing Videa key");
        const keyBytes: number[] = [];
        for (let i = 0; i < key.length; i++) keyBytes.push(key.charCodeAt(i) & 255);
        const state: number[] = [];
        for (let i = 0; i < 256; i++) state[i] = i;
        let j = 0;
        for (let i = 0; i < 256; i++) {
            j = (j + state[i] + keyBytes[i % keyBytes.length]) % 256;
            const temp = state[i]; state[i] = state[j]; state[j] = temp;
        }
        let output = "";
        let i = 0; j = 0;
        for (let k = 0; k < data.length; k++) {
            i = (i + 1) % 256;
            j = (j + state[i]) % 256;
            const temp = state[i]; state[i] = state[j]; state[j] = temp;
            output += String.fromCharCode(data[k] ^ state[(state[i] + state[j]) % 256]);
        }
        return output;
    }
}

const provider = new Provider();
provider;
