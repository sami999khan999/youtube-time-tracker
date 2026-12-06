// === Popup: Music ===
// YouTube Music in the popup: its home page (and your own playlists when
// you're signed in), and search with its filters. A song starts its radio, so
// similar songs follow; albums and playlists open like any other playlist.

(() => {
  const { ICONS, send, el, $, iconBtn, enqueue, messageRow, emptyState, registerView, showView, makeFeed, dragScroll, saver, restoreFeed } = window.pp;

  const HOME_KEY = "ytt_popup_music";          // kept for the browser session
  const SEARCH_KEY = "ytt_popup_music_search";

  async function playSong(v) {
    const video = { id: v.id, title: v.title, channel: v.channel || "", length: v.length };
    await send({
      action: "PLAYER_PLAY_LIST",
      videos: [video],
      startAt: 0,
      source: { id: `yt:RDAMVM${v.id}`, name: `${v.title} radio`, mix: true },
    });
    showView("player");
  }

  const results = makeFeed({
    listId: "pp-music-results",
    view: "music",
    chipsId: "pp-music-chips",
    source: ytMusic,
    onPlay: playSong,
    onBusy: (busy) => $("pp-music-refresh").classList.toggle("spinning", busy),
    onChange: saver(SEARCH_KEY),
  });

  // ─── Home ───
  // Laid out as on YouTube Music: each shelf is a row you scroll sideways
  // (drag, trackpad, or the arrows by its title). Playlists and albums are
  // square cards; a shelf of songs is a grid of short rows, four to a column.
  // The rest of the next card or column peeks in at the edge.
  let shelves = null;
  let loading = false;
  let relayout = false;                        // the layout changed mid-load
  let query = "";                              // the search being shown, if any
  const SONG_ROWS = 4;

  const playBtn = (title, onClick) => {
    const b = el("button", "pp-mcard-play");
    b.type = "button";
    b.title = title;
    b.innerHTML = ICONS.play;
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      onClick();
    });
    return b;
  };
  // A cover: fades in over its placeholder once it's there. YouTube Music's own
  // pictures come in any size, so ask for the one shown (at 2x).
  function cover(src, px) {
    const img = el("img", "pp-cover");
    img.alt = "";
    img.loading = "lazy";
    img.addEventListener("load", () => img.classList.add("in"), { once: true });
    img.src = src.replace(/=w\d+-h\d+/, `=w${px * 2}-h${px * 2}`);
    return img;
  }
  // A playlist, album or song as a card. `by` is left off when every card on
  // the shelf has the same one (your own playlists).
  function card(v, showBy) {
    const isList = v.kind === "playlist";
    const li = el("li", "pp-mcard");
    li.title = isList ? `Open ${v.title}` : `Play ${v.title}`;
    const art = el("div", "pp-mcard-art");
    art.append(cover(v.thumbnail || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`, 132));
    art.append(playBtn(isList ? "Play all" : "Play", () => (isList ? window.pp.playYtList(v) : playSong(v))));
    const sub = isList ? [v.count, showBy ? v.channel : ""] : [showBy ? v.channel : "", v.length];
    li.append(art, el("span", "pp-mcard-title", v.title), el("span", "pp-mcard-sub", sub.filter(Boolean).join(" • ")));
    li.addEventListener("click", () => (isList ? window.pp.openYtList(v) : playSong(v)));
    return li;
  }
  // A song (or, in list view, a playlist or album) as a short row: art,
  // title, artist, and its buttons on hover.
  function songRow(v, showBy) {
    const isList = v.kind === "playlist";
    const li = el("li", "pp-msong");
    li.title = isList ? `Open ${v.title}` : `Play ${v.title}`;
    const art = el("div", "pp-msong-art");
    art.append(
      cover(v.thumbnail || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, 44),
      playBtn(isList ? "Play all" : "Play", () => (isList ? window.pp.playYtList(v) : playSong(v))),
    );
    const text = el("div", "pp-msong-text");
    const sub = isList ? [v.count, showBy ? v.channel : ""] : [showBy ? v.channel : "", v.extra || v.length];
    text.append(el("span", "pp-msong-title", v.title), el("span", "pp-msong-sub", sub.filter(Boolean).join(" • ")));
    li.append(art, text);
    if (!isList) {
      const acts = el("div", "pp-msong-acts");
      acts.append(
        iconBtn("queue", "Add to Up Next", (b) => enqueue(v, b)),
        iconBtn("playlistAdd", "Save to playlist", () => yttOpenPlaylistPicker(v)),
      );
      li.append(acts);
    }
    li.addEventListener("click", () => (isList ? window.pp.openYtList(v) : playSong(v)));
    return li;
  }
  // The first shelf has no title line of its own: its title and arrows are at
  // the top, beside Refresh (paintHead). In list view (the list/card switch)
  // every shelf is a plain column of rows instead, with no arrows.
  function shelfEl(shelf, i) {
    const items = shelf.items;
    const rows = yttViewMode === "list";
    const songs = rows || (items.length > SONG_ROWS && items.every((v) => v.kind !== "playlist"));
    const showBy = new Set(items.map((v) => v.channel)).size > 1 || items.length === 1;
    const box = el("section", "pp-shelf");
    const list = el("ul", rows ? "pp-msongs pp-mlist" : songs ? "pp-msongs" : "pp-mcards");
    if (songs && !rows) list.style.setProperty("--rows", String(Math.min(SONG_ROWS, items.length)));
    list.append(...items.map((v) => (songs ? songRow(v, showBy) : card(v, showBy))));
    const nav = el("div", "pp-shelf-nav");
    const step = (dir) => list.scrollBy({ left: dir * list.clientWidth * 0.85, behavior: "smooth" });
    const prev = iconBtn("chevron", "Back", () => step(-1));
    const next = iconBtn("chevron", "More", () => step(1));
    prev.classList.add("pp-shelf-prev");
    nav.append(prev, next);
    // The arrows only while there's more that way.
    const sync = () => {
      const max = list.scrollWidth - list.clientWidth;
      nav.classList.toggle("hidden", max <= 2);
      prev.disabled = list.scrollLeft <= 2;
      next.disabled = list.scrollLeft >= max - 2;
    };
    if (rows) nav.classList.add("hidden");
    else {
      list.addEventListener("scroll", sync, { passive: true });
      new ResizeObserver(sync).observe(list);
      dragScroll(list, { wheel: false });
    }
    if (i === 0) $("pp-music-nav").replaceChildren(nav);
    else {
      const head = el("div", "pp-shelf-head");
      head.append(el("h3", "pp-shelf-title", shelf.title), nav);
      box.append(head);
    }
    box.append(list);
    return box;
  }
  function paintHead() {
    $("pp-music-name").textContent = query ? `Results for "${query}"` : shelves?.[0]?.title || "YouTube Music";
    $("pp-music-nav").classList.toggle("hidden", !!query);
  }
  // A shelf still on its way: the shape of one, without the content.
  function skeleton(head = true) {
    const box = el("section", "pp-shelf pp-skel");
    box.setAttribute("aria-hidden", "true");
    if (head) box.append(el("div", "pp-shelf-head"));
    const list = el("ul", "pp-mcards");
    for (let i = 0; i < 4; i++) {
      const li = el("li", "pp-mcard");
      li.append(el("div", "pp-mcard-art"), el("span", "pp-skel-line"), el("span", "pp-skel-line short"));
      list.append(li);
    }
    box.append(list);
    return box;
  }
  // `add`: keep the shelves already there and add the new ones after them.
  // `more`: others are still loading.
  function paintHome({ add = false, more = false } = {}) {
    const box = $("pp-music-home");
    if (add) box.querySelectorAll(".pp-skel").forEach((s) => s.remove());
    else {
      $("pp-music-nav").replaceChildren();
      box.replaceChildren();
    }
    const have = box.children.length;
    box.append(...(shelves || []).slice(have).map((s, i) => shelfEl(s, have + i)));
    if (more) box.append(skeleton());
    else if (!shelves?.length) box.append(emptyState({ icon: "disc", title: "Nothing here yet", text: "Search for a song, an album or a playlist." }));
    paintHead();
  }
  async function loadHome(force = false) {
    if (loading || (shelves && !force)) return;
    loading = true;
    $("pp-music-refresh").classList.add("spinning");
    try {
      if (!force) shelves = (await chrome.storage.session.get(HOME_KEY))[HOME_KEY] || null;
      // Nothing to show yet: shelves appear as they come. A refresh keeps the
      // ones on screen until the new ones are all there.
      const fresh = !shelves;
      let add = false;
      if (fresh) $("pp-music-home").replaceChildren(skeleton(false), skeleton(), skeleton());
      if (fresh || force) {
        shelves = await ytMusic.home((part) => {
          if (!fresh) return;
          shelves = part;
          paintHome({ add, more: true });
          add = true;
        });
        chrome.storage.session.set({ [HOME_KEY]: shelves }).catch(() => {});
      }
      paintHome({ add: add && !relayout });
    } catch {
      if (shelves) paintHome();
      else $("pp-music-home").replaceChildren(messageRow("Couldn't reach YouTube Music."));
    } finally {
      loading = false;
      relayout = false;
      $("pp-music-refresh").classList.remove("spinning");
    }
  }

  // ─── Search ───
  function setMode(q) {
    query = q || "";
    paintHead();
    $("pp-music-home").classList.toggle("hidden", !!q);
    $("pp-music-input").value = q || "";
    $("pp-music-clear").style.display = q ? "flex" : "none";
  }
  function search(q) {
    setMode(q);
    results.load({ url: q, endpoint: "search", query: q, emptyText: "No results." });
  }
  function clear() {
    results.reset();
    setMode("");
    chrome.storage.session.remove(SEARCH_KEY).catch(() => {});
    loadHome();
  }

  registerView({
    name: "music",
    nav: { title: "Music", icon: "music", order: 35 },
    html: `
      <div class="ytt-search-row">
        <form id="pp-music-form" class="list-search-bar">
          <span class="list-search-icon">${ICONS.search}</span>
          <input id="pp-music-input" class="list-search-input" type="text" placeholder="Search YouTube Music..." autocomplete="off" spellcheck="false">
          <button type="button" id="pp-music-clear" class="list-search-clear" title="Clear search" style="display:none">${ICONS.close}</button>
        </form>
        ${yttViewToggleHTML()}
      </div>
      <div id="pp-music-chips" class="pp-fchips hidden"></div>
      <div class="pp-view-head">
        <h3 class="pp-view-title"><span id="pp-music-name" class="pp-view-name">YouTube Music</span></h3>
        <div class="pp-tools">
          <div id="pp-music-nav"></div>
          <button type="button" id="pp-music-refresh" class="delete-video-btn popup-refresh" title="Refresh">${ICONS.refresh}</button>
        </div>
      </div>
      <ul id="pp-music-results" class="popup-list ytt-cardable"></ul>
      <div id="pp-music-home"></div>`,
    onShow() {
      if (results.state) return;
      restoreFeed(SEARCH_KEY, results, loadHome, (saved) => setMode(saved.opts.query));
    },
    bind() {
      dragScroll($("pp-music-chips"));
      $("pp-music-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const q = $("pp-music-input").value.trim();
        if (q) search(q);
      });
      $("pp-music-input").addEventListener("input", () => {
        $("pp-music-clear").style.display = $("pp-music-input").value ? "flex" : "none";
      });
      $("pp-music-clear").addEventListener("click", clear);
      $("pp-music-refresh").addEventListener("click", () => (results.state ? results.refresh() : loadHome(true)));
      // The list/card switch: lay the shelves out again (search results
      // follow it on their own).
      document.addEventListener("ytt-view-mode", () => {
        if (loading) relayout = true;
        else if (shelves) paintHome();
      });
    },
  });
})();
