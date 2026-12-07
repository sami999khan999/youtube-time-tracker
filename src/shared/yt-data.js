// === Reading YouTube's own page data (no API key) ===
// Shared by the popup (Browse feed, search) and the background (saving
// YouTube playlists). A page's first batch comes from the ytInitialData in its
// HTML; later batches from YouTube's internal API (youtubei) with the
// continuation token the previous batch ended with, like youtube.com does.

const ytData = (() => {
  const textOf = (t) =>
    !t ? "" : typeof t === "string" ? t : t.simpleText || t.content || (t.runs || []).map((r) => r.text).join("");

  // How much of a video you've watched, 0-100, from the red bar YouTube draws
  // under its thumbnail (older renderers: a resume overlay; lockups: a
  // progress-bar view model). 0 when there's none.
  const watchedOf = (o) => {
    const m = JSON.stringify(o || {}).match(/"(?:percentDurationWatched|startPercent)":(\d+(?:\.\d+)?)/);
    return m ? Math.min(100, Number(m[1])) : 0;
  };

  const bigThumb = (thumbs) => {
    let url = (thumbs || []).at(-1)?.url || "";
    return url.startsWith("//") ? "https:" + url : url;
  };

  // Videos in a chunk of page data, skipping ids already in `seen`. With
  // { playlists: true } playlists and mixes come too, as
  // { kind: "playlist", id: listId, firstVideo, count, thumbnail, ... }.
  function collectVideos(root, seen = new Set(), { playlists = false } = {}) {
    const out = [];
    const add = (v) => {
      const key = v.kind === "playlist" ? "pl:" + v.id : v.id;
      if (!v.id || seen.has(key)) return;
      seen.add(key);
      out.push(v);
    };
    (function walk(o) {
      if (!o || typeof o !== "object") return;
      if (Array.isArray(o)) return o.forEach(walk);
      if (playlists) {
        const pl = playlistOf(o);
        if (pl) return void add(pl);
      }
      // Search results, channel pages, playlists (and the watch page's list).
      const vr = o.videoRenderer || o.playlistVideoRenderer || o.playlistPanelVideoRenderer || o.compactVideoRenderer;
      if (vr?.videoId) {
        add({
          id: vr.videoId,
          title: textOf(vr.title),
          channel: textOf(vr.ownerText || vr.shortBylineText || vr.longBylineText),
          length: textOf(vr.lengthText),
          extra: [textOf(vr.shortViewCountText || vr.viewCountText), textOf(vr.publishedTimeText)].filter(Boolean).join(" · "),
          watched: watchedOf(vr.thumbnailOverlays),
        });
        return;
      }
      // Home feed and newer layouts.
      const lv = o.lockupViewModel;
      if (lv?.contentId && lv.contentType === "LOCKUP_CONTENT_TYPE_VIDEO") {
        const md = lv.metadata?.lockupMetadataViewModel;
        const rows = md?.metadata?.contentMetadataViewModel?.metadataRows || [];
        const badge = JSON.stringify(lv.contentImage || {}).match(/"text":"(\d+(?::\d+)+)"/);
        // Usually two lines: channel, then views · date. On a channel's own
        // page there's only the second, and some layouts put the views first,
        // so the channel is the first part that isn't a count or a date.
        const parts = (row) => (row?.metadataParts || []).map((p) => textOf(p.text)).filter(Boolean);
        const all = rows.flatMap(parts);
        const isStat = (t) =>
          /^[\d.,]+\s*[KMB]?(\s+(views?|watching|subscribers?))?$/i.test(t) ||
          /\b(views?|watching|waiting)\b|\bago$|^(Streamed|Premiered?|Scheduled|Updated)\b/i.test(t);
        const channel = all.find((t) => !isStat(t)) || "";
        add({
          id: lv.contentId,
          title: textOf(md?.title),
          channel,
          length: badge?.[1] || "",
          extra: all.filter((t) => t !== channel).join(" · "),
          watched: watchedOf(lv.contentImage),
        });
        return;
      }
      Object.values(o).forEach(walk);
    })(root);
    return out;
  }

  // A playlist or mix card: the newer lockup (search, home) or the older
  // playlistRenderer / radioRenderer. null for anything else.
  function playlistOf(o) {
    const lv = o.lockupViewModel;
    if (lv?.contentId && /PLAYLIST|PODCAST/.test(lv.contentType || "")) {
      const md = lv.metadata?.lockupMetadataViewModel;
      const parts = (md?.metadata?.contentMetadataViewModel?.metadataRows || [])
        .flatMap((r) => (r.metadataParts || []).map((p) => textOf(p.text)))
        .filter(Boolean);
      const img = lv.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel || lv.contentImage?.thumbnailViewModel;
      const badge = JSON.stringify(img?.overlays || []).match(/"text":"([^"]+)"/)?.[1] || "";
      const cmd = lv.rendererContext?.commandContext?.onTap?.innertubeCommand || {};
      const firstVideo = cmd.watchEndpoint?.videoId || JSON.stringify(md || {}).match(/"videoId":"([\w-]{11})"/)?.[1] || "";
      const isMix = /^RD/.test(lv.contentId) || /^mix$/i.test(badge);
      // The byline is "<channel> · Playlist"; the rows after it are a few of
      // its videos and "View full playlist".
      const channel = parts[0] && !/^(Playlist|Mix|Podcast|Course)$/i.test(parts[0]) ? parts[0] : isMix ? "YouTube" : "";
      return {
        kind: "playlist",
        id: lv.contentId,
        title: textOf(md?.title),
        channel,
        count: badge,
        mix: isMix,
        firstVideo,
        thumbnail: bigThumb(img?.image?.sources),
      };
    }
    const pr = o.playlistRenderer || o.radioRenderer || o.compactRadioRenderer || o.gridPlaylistRenderer;
    if (pr?.playlistId) {
      const isMix = !!(o.radioRenderer || o.compactRadioRenderer) || /^RD/.test(pr.playlistId);
      const count = textOf(pr.videoCountText) || (pr.videoCount ? `${pr.videoCount} videos` : "") || (isMix ? "Mix" : "");
      return {
        kind: "playlist",
        id: pr.playlistId,
        title: textOf(pr.title),
        channel: textOf(pr.shortBylineText || pr.longBylineText) || (isMix ? "YouTube" : ""),
        count: /^\d+$/.test(count) ? `${count} videos` : count,
        mix: isMix,
        firstVideo: pr.navigationEndpoint?.watchEndpoint?.videoId || "",
        thumbnail: bigThumb((pr.thumbnails?.[0] || pr.thumbnail)?.thumbnails),
      };
    }
    return null;
  }

  // The filter chips over a feed (home: All, Music, Gaming...; search: All,
  // Videos, Recently uploaded...; a channel: Latest, Popular, Oldest). Only the
  // first chip bar found. Each: { text, selected, token, endpoint } where
  // token + endpoint ask youtubei for that filter's first batch.
  function collectChips(root) {
    let chips = null;
    const chipOf = (c) => {
      const r = c.chipCloudChipRenderer;
      const vm = c.chipViewModel;
      const text = r ? textOf(r.text) : vm?.text;
      if (!text) return null;
      const ep = r ? r.navigationEndpoint : vm.tapCommand?.innertubeCommand;
      const token = ep?.continuationCommand?.token || null;
      const api = ep?.commandMetadata?.webCommandMetadata?.apiUrl || "";
      return {
        text,
        selected: !!(r ? r.isSelected : vm.selected),
        token,
        endpoint: /search/.test(api) ? "search" : "browse",
      };
    };
    (function walk(o) {
      if (chips || !o || typeof o !== "object") return;
      if (Array.isArray(o)) return o.forEach(walk);
      const group = o.chipCloudRenderer || o.feedFilterChipBarRenderer || o.chipBarViewModel;
      if (group) {
        const list = (group.chips || group.contents || []).map(chipOf).filter(Boolean);
        if (list.length) chips = list;
        return;
      }
      Object.values(o).forEach(walk);
    })(root);
    return chips || [];
  }

  // The token for the next batch: the last "load more" item in this chunk.
  function nextToken(root) {
    let token = null;
    (function walk(o) {
      if (!o || typeof o !== "object") return;
      if (Array.isArray(o)) return o.forEach(walk);
      const ci = o.continuationItemRenderer;
      if (ci) {
        const t =
          ci.continuationEndpoint?.continuationCommand?.token ||
          ci.button?.buttonRenderer?.command?.continuationCommand?.token;
        if (t) token = t;
        return;
      }
      // Newer layout (playlists, some feeds).
      const cv = o.continuationItemViewModel;
      if (cv) {
        const t = cv.continuationCommand?.innertubeCommand?.continuationCommand?.token || cv.continuationCommand?.token;
        if (t) token = t;
        return;
      }
      Object.values(o).forEach(walk);
    })(root);
    return token;
  }

  // The JSON object at `"key":` in the page source (ytcfg fields).
  function jsonAfter(html, key) {
    const start = html.indexOf(`"${key}":{`);
    if (start < 0) return null;
    let j = start + key.length + 3, depth = 0, inStr = false;
    const from = j;
    for (; j < html.length; j++) {
      const c = html[j];
      if (inStr) { if (c === "\\") j++; else if (c === '"') inStr = false; }
      else if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) break;
    }
    try { return JSON.parse(html.slice(from, j + 1)); } catch { return null; }
  }

  // Fetch a youtube.com page: its initial data and the client config needed
  // to ask for more.
  async function fetchPage(url) {
    const html = await (await fetch(url, { credentials: "include", cache: "no-store" })).text();
    const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
    return {
      data: m ? JSON.parse(m[1]) : null,
      cfg: {
        key: html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1],
        context: jsonAfter(html, "INNERTUBE_CONTEXT"),
        authUser: html.match(/"SESSION_INDEX":"?(\d+)/)?.[1] || "0",
        clientName: html.match(/"INNERTUBE_CONTEXT_CLIENT_NAME":(\d+)/)?.[1] || "1",
        clientVersion: html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] || "",
        loggedIn: /"LOGGED_IN":true/.test(html),
      },
    };
  }

  // Signed-in requests carry a SAPISIDHASH made from the SAPISID cookie, as
  // youtube.com's own scripts do. Without it later batches come back logged
  // out (generic recommendations, no private playlists).
  async function authHeader() {
    const c = await chrome.cookies?.get({ url: "https://www.youtube.com", name: "SAPISID" }).catch(() => null);
    if (!c) return null;
    const ts = Math.floor(Date.now() / 1000);
    const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(`${ts} ${c.value} https://www.youtube.com`));
    const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
    return `SAPISIDHASH ${ts}_${hex}`;
  }

  // A signed-in call to YouTube's internal API (youtubei/v1/<endpoint>).
  async function api(cfg, endpoint, body) {
    if (!cfg?.context) throw new Error("YouTube didn't send what's needed to ask for this");
    const headers = {
      "Content-Type": "application/json",
      "X-Origin": "https://www.youtube.com",
      "X-Goog-AuthUser": cfg.authUser,
      "X-Youtube-Client-Name": cfg.clientName,
      "X-Youtube-Client-Version": cfg.clientVersion,
    };
    const auth = await authHeader();
    if (auth) headers.Authorization = auth;
    const res = await fetch(`https://www.youtube.com/youtubei/v1/${endpoint}?${cfg.key ? `key=${cfg.key}&` : ""}prettyPrint=false`, {
      method: "POST",
      credentials: "include",
      headers,
      body: JSON.stringify({ context: cfg.context, ...body }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error?.message || `YouTube said no (${res.status})`);
    return json;
  }

  // The next batch after `token` (endpoint: "browse" or "search").
  async function fetchMore(cfg, endpoint, token) {
    if (!token) throw new Error("Nothing more to load");
    return api(cfg, endpoint, { continuation: token });
  }

  // The playlist id in a YouTube URL (or a bare id).
  function playlistIdFrom(text) {
    const s = String(text || "").trim();
    const m = s.match(/[?&]list=([\w-]+)/);
    if (m) return m[1];
    return /^(PL|OL|UU|FL|LL|RD)[\w-]{10,}$/.test(s) ? s : null;
  }

  // Every video in a YouTube playlist, with its title.
  async function fetchPlaylist(listId, maxPages = 60) {
    const { data, cfg } = await fetchPage(`https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`);
    if (!data) throw new Error("Couldn't read the playlist");
    const title =
      data.metadata?.playlistMetadataRenderer?.title ||
      textOf(data.header?.playlistHeaderRenderer?.title) ||
      textOf(data.header?.pageHeaderRenderer?.pageTitle) ||
      "YouTube playlist";
    const seen = new Set();
    const videos = collectVideos(data.contents || data, seen);
    let token = nextToken(data.contents || data);
    for (let i = 0; token && i < maxPages; i++) {
      const more = await fetchMore(cfg, "browse", token);
      videos.push(...collectVideos(more, seen));
      token = nextToken(more);
    }
    if (!videos.length) throw new Error("This playlist is empty or private");
    return { title, videos };
  }

  // The suggested videos beside a watch page's video.
  const relatedOf = (data) => collectVideos(data?.contents?.twoColumnWatchNextResults?.secondaryResults || {});
  async function fetchRelated(videoId) {
    const { data } = await fetchPage(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`);
    return relatedOf(data);
  }
  // A video's replay graph ("most replayed"): [{ start (seconds), score 0-1 }].
  async function fetchHeat(videoId) {
    const { data } = await fetchPage(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`);
    const list = (data?.frameworkUpdates?.entityBatchUpdate?.mutations || [])
      .map((m) => m.payload?.macroMarkersListEntity)
      .find((m) => m?.markersList?.markerType === "MARKER_TYPE_HEATMAP");
    return (list?.markersList.markers || []).map((m) => ({ start: m.startMillis / 1000, score: m.intensityScoreNormalized }));
  }
  // A mix has no end: watching from its last video gives the next batch.
  async function fetchMixFrom(listId, videoId) {
    const { data } = await fetchPage(
      `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&list=${encodeURIComponent(listId)}`,
    );
    return collectVideos(data?.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents || []);
  }

  // Channels in a chunk of page data (the subscriptions list).
  function collectChannels(root, seen = new Set()) {
    const out = [];
    (function walk(o) {
      if (!o || typeof o !== "object") return;
      if (Array.isArray(o)) return o.forEach(walk);
      const c = o.channelRenderer || o.gridChannelRenderer;
      if (c?.channelId) {
        if (!seen.has(c.channelId)) {
          seen.add(c.channelId);
          let avatar = c.thumbnail?.thumbnails?.at(-1)?.url || "";
          if (avatar.startsWith("//")) avatar = "https:" + avatar;
          // In the current layout subscriberCountText holds the @handle and
          // videoCountText the subscriber count.
          const texts = [textOf(c.subscriberCountText), textOf(c.videoCountText)].filter(Boolean);
          out.push({
            id: c.channelId,
            name: textOf(c.title),
            avatar,
            handle: texts.find((t) => t.startsWith("@")) || "",
            subs: texts.find((t) => !t.startsWith("@")) || "",
          });
        }
        return;
      }
      Object.values(o).forEach(walk);
    })(root);
    return out;
  }

  // Every channel the signed-in user subscribes to, A to Z.
  async function fetchSubscriptions(maxPages = 40) {
    const { data, cfg } = await fetchPage("https://www.youtube.com/feed/channels");
    if (!cfg.loggedIn) throw new Error("Sign in to YouTube to see your subscriptions");
    if (!data) throw new Error("Couldn't read your subscriptions");
    const seen = new Set();
    const channels = collectChannels(data.contents || data, seen);
    let token = nextToken(data.contents || data);
    for (let i = 0; token && i < maxPages; i++) {
      const more = await fetchMore(cfg, "browse", token);
      channels.push(...collectChannels(more, seen));
      token = nextToken(more);
    }
    return channels.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }

  return {
    textOf, collectVideos, collectChips, collectChannels, nextToken, jsonAfter, fetchPage, fetchMore, api,
    playlistIdFrom, fetchPlaylist, fetchSubscriptions, relatedOf, fetchRelated, fetchHeat, fetchMixFrom,
  };
})();

if (typeof self !== "undefined") self.ytData = ytData;
