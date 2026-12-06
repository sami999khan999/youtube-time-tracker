// === YouTube Music: search, home and your library (no API key) ===
// YouTube Music asks YouTube's internal API as its own client, so this does
// the same through ytData.api (signed in as you, if you are). Its songs,
// albums and playlists are ordinary YouTube ones, so they come out in the
// shape ytData gives and play in the background player like the rest.
// The same functions as ytData, so a list can load from either.

const ytMusic = (() => {
  const textOf = (t) => (!t ? "" : typeof t === "string" ? t : t.simpleText || (t.runs || []).map((r) => r.text).join(""));

  function find(root, key) {
    const out = [];
    (function walk(o) {
      if (!o || typeof o !== "object") return;
      if (Array.isArray(o)) return o.forEach(walk);
      for (const [k, v] of Object.entries(o)) {
        if (k === key) out.push(v);
        else walk(v);
      }
    })(root);
    return out;
  }

  // One song, video, album or playlist. null: something else (an artist, a podcast).
  // r: musicResponsiveListItemRenderer (a row) or musicTwoRowItemRenderer (a card).
  function itemOf(r) {
    const cols = (r.flexColumns || []).map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text);
    const title = r.title || cols[0];
    const name = textOf(title);
    const play = find(r.overlay || r.thumbnailOverlay, "playNavigationEndpoint")[0] || {};
    const open = r.navigationEndpoint || title?.runs?.[0]?.navigationEndpoint || {};
    const runs = r.subtitle ? r.subtitle.runs || [] : cols.slice(1).flatMap((c) => c?.runs || []);
    const parts = runs.map((x) => x.text.trim()).filter((t) => t && t !== "•");
    const page = (x) => x.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || "";
    const by = runs.filter((x) => /ARTIST|USER_CHANNEL/.test(page(x))).map((x) => x.text).join(", ");
    const kind = /^(Song|Video|Album|Single|EP|Playlist|Episode)$/i.test(parts[0] || "") ? parts[0] : "";

    const videoId = r.playlistItemData?.videoId || play.watchEndpoint?.videoId || open.watchEndpoint?.videoId;
    const browse = open.browseEndpoint?.browseId || "";
    const listId = play.watchPlaylistEndpoint?.playlistId || (browse.startsWith("VL") ? browse.slice(2) : "");
    if (!name) return null;
    if (videoId && !/^(VL|MPRE)/.test(browse)) {
      const fixed = (r.fixedColumns || []).map((c) => textOf(c.musicResponsiveListItemFixedColumnRenderer?.text));
      return {
        id: videoId,
        title: name,
        channel: by || parts.find((p) => p !== kind && !/^\d/.test(p)) || "",
        length: [...parts, ...fixed].find((t) => /^\d+(:\d\d)+$/.test(t)) || "",
        extra: parts.find((t) => /\b(plays|views)$/.test(t)) || "",
      };
    }
    // An artist's button plays their songs; that isn't a list to open.
    if (!listId || /^UC/.test(browse)) return null;
    const thumbs = find(r.thumbnail || r.thumbnailRenderer, "thumbnails")[0] || [];
    const album = browse.startsWith("MPRE") || /^OLAK/.test(listId);
    return {
      kind: "playlist",
      id: listId,
      title: name,
      channel: by || parts.find((p) => p !== kind && !/^\d/.test(p)) || "",
      count: parts.find((t) => /\b(songs|tracks)$/.test(t)) || kind || (album ? "Album" : "Playlist"),
      mix: /^RD(?!CLAK)/.test(listId), // RDCLAK…: YouTube Music's own playlists
      firstVideo: "",
      thumbnail: thumbs.at(-1)?.url || "",
    };
  }

  // Everything playable in a chunk of data, in order, skipping what's in `seen`.
  function collectVideos(root, seen = new Set()) {
    const out = [];
    (function walk(o) {
      if (!o || typeof o !== "object") return;
      if (Array.isArray(o)) return o.forEach(walk);
      const r = o.musicResponsiveListItemRenderer || o.musicTwoRowItemRenderer;
      if (!r) return Object.values(o).forEach(walk);
      const v = itemOf(r);
      const key = v && (v.kind ? `pl:${v.id}` : v.id);
      if (!v || seen.has(key)) return;
      seen.add(key);
      out.push(v);
    })(root);
    return out;
  }

  // Search's filters. Only those whose results can be played here.
  function collectChips(root) {
    const chips = find(root, "chipCloudChipRenderer")
      .map((c) => ({ text: textOf(c.text), selected: !!c.isSelected, endpoint: "search", body: c.navigationEndpoint?.searchEndpoint }))
      .filter((c) => /^(Songs|Videos|Albums|Community playlists|Featured playlists)$/.test(c.text))
      .map((c) => ({ ...c, body: c.body && { query: c.body.query, params: c.body.params } }));
    if (!chips.length) return [];
    const order = ["Songs", "Videos", "Albums", "Featured playlists", "Community playlists"];
    chips.sort((a, b) => order.indexOf(a.text) - order.indexOf(b.text));
    return [{ text: "All", selected: !chips.some((c) => c.selected) }, ...chips];
  }

  const nextToken = (root) =>
    find(root, "nextContinuationData")[0]?.continuation ||
    find(root, "continuationItemRenderer")[0]?.continuationEndpoint?.continuationCommand?.token ||
    null;

  // Who's asking: YouTube Music's web client (its version is a date).
  async function config() {
    const day = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10).replace(/-/g, "");
    const clientVersion = `1.${day}.01.00`;
    // With several accounts signed in, the one YouTube itself is using.
    const home = await chrome.storage.session.get("ytt_popup_home").catch(() => ({}));
    return {
      context: { client: { clientName: "WEB_REMIX", clientVersion, hl: "en" } },
      clientName: "67",
      clientVersion,
      authUser: home.ytt_popup_home?.cfg?.authUser || "0",
    };
  }
  const api = (cfg, endpoint, body) => ytData.api(cfg, endpoint, body);
  const fetchMore = (cfg, endpoint, token) => ytData.fetchMore(cfg, endpoint, token);

  // A search's first results.
  async function fetchPage(query) {
    const cfg = await config();
    return { data: await api(cfg, "search", { query }), cfg };
  }

  // YouTube Music's home page, as shelves: [{ title, items }].
  function shelvesOf(root) {
    return [...find(root, "musicCarouselShelfRenderer"), ...find(root, "musicShelfRenderer"), ...find(root, "gridRenderer")]
      .map((s) => ({ title: textOf(find(s.header, "title")[0] || s.title), items: collectVideos(s.contents || s.items) }))
      .filter((s) => s.items.length);
  }
  // It comes in parts: onPart gets the shelves so far, while more are on the way.
  async function home(onPart = () => {}) {
    const cfg = await config();
    const [first, library] = await Promise.all([
      api(cfg, "browse", { browseId: "FEmusic_home" }),
      // Your playlists; signed out there are none.
      api(cfg, "browse", { browseId: "FEmusic_liked_playlists" }).catch(() => null),
    ]);
    const mine = collectVideos(library).filter((v) => v.kind);
    const shelves = [...(mine.length ? [{ title: "Your playlists", items: mine }] : []), ...shelvesOf(first)];
    for (let token = nextToken(first), i = 0; token && i < 2; i++) {
      if (shelves.length) onPart([...shelves]);
      const more = await fetchMore(cfg, "browse", token).catch(() => null);
      shelves.push(...shelvesOf(more));
      token = nextToken(more);
    }
    return shelves;
  }

  return { collectVideos, collectChips, nextToken, api, fetchMore, fetchPage, shelvesOf, home };
})();

if (typeof module !== "undefined") module.exports = ytMusic;
else self.ytMusic = ytMusic;
