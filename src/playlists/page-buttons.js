// === Playlists on YouTube pages ===
// - A "Save to playlist" button on thumbnails while hovered: one button that
//   moves to whichever thumbnail the mouse is over, instead of one per video.
// - A "Playlist" button on the watch page, next to Like / Share.
// - A "Save to Stillwatch" button on YouTube's own playlists (playlist pages and
//   watch pages playing a list), which copies the whole list; on a mix,
//   "Save mix" saves the videos in the watch page's mix panel.
// - The right-click menu's "Save to playlist" asks this script which video
//   was right-clicked.

(() => {
  if (window.top !== window) return; // not in the extension's own player frames

  // ─── Thumbnails ───
  const THUMB = "ytd-thumbnail, yt-thumbnail-view-model, .yt-lockup-view-model__content-image, a.reel-item-endpoint";
  const ITEM =
    "ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, " +
    "ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer, yt-lockup-view-model, ytd-reel-item-renderer, " +
    "ytm-shorts-lockup-view-model, ytd-rich-grid-media";

  const idFromHref = (href) => {
    const m = String(href || "").match(/(?:[?&]v=|\/shorts\/)([\w-]{11})/);
    return m ? m[1] : null;
  };
  const textIn = (root, sel) => root?.querySelector(sel)?.textContent?.trim() || "";

  function videoFromItem(thumb) {
    const item = thumb.closest(ITEM) || thumb.parentElement;
    const link = thumb.closest("a[href]") || thumb.querySelector("a[href]") || item?.querySelector("a[href*='watch?v='], a[href*='/shorts/']");
    const id = idFromHref(link?.getAttribute("href"));
    if (!id) return null;
    return {
      id,
      title:
        textIn(item, "#video-title") ||
        textIn(item, ".yt-lockup-metadata-view-model__title") ||
        textIn(item, "h3") ||
        "",
      channel:
        textIn(item, "ytd-channel-name #text") ||
        textIn(item, "#byline") ||
        textIn(item, ".yt-content-metadata-view-model__metadata-text") ||
        textIn(item, ".yt-content-metadata-view-model-wiz__metadata-text") ||
        textIn(item, "[class*='content-metadata'] [class*='metadata-text']") ||
        "",
      length: (thumb.textContent.match(/\b\d+(?::\d{2})+\b/) || [""])[0],
    };
  }

  // Where the button lives:
  // - over a thumbnail: floating in <body>, fixed over it (a button inside
  //   the thumbnail would be covered once YouTube's hover preview starts);
  // - over YouTube's inline preview (ytd-video-preview, laid over the
  //   thumbnail after a moment of hover): inside the preview, so moving onto
  //   the button still counts as hovering the preview and it keeps playing.
  const PREVIEW = "ytd-video-preview, #video-preview, #inline-player-container";
  const btn = document.createElement("button");
  btn.className = "ytt-pl-thumb-btn";
  btn.title = "Save to playlist";
  btn.innerHTML = YTT_PL_ICON.add;
  let current = null; // { thumb, video, preview }  preview: the element it's inside, if any

  const visible = (el) => !!el?.isConnected && el.getBoundingClientRect().width > 0;
  const hide = () => {
    btn.classList.remove("show");
    current = null;
  };
  const placeBtn = () => {
    if (!current) return;
    if (current.preview && visible(current.preview)) return; // inside it: CSS places it
    if (current.preview) {
      // The preview closed: back onto the thumbnail.
      current.preview = null;
      btn.classList.remove("inside");
      document.body.appendChild(btn);
    }
    const r = current.thumb.isConnected ? current.thumb.getBoundingClientRect() : null;
    if (!r?.width || r.bottom < 0 || r.top > innerHeight) return hide();
    const top = uncoveredTop(current.thumb, r);
    if (top == null) return hide();
    btn.style.top = `${Math.round(top)}px`;
    btn.style.left = `${Math.round(r.left + 6)}px`;
  };
  // The thumbnail may be partly under YouTube's sticky bars (the masthead,
  // the chip bar): the button goes below them, on the part still showing,
  // and hides when too little of the thumbnail is left.
  const BTN = 32;
  const uncoveredTop = (thumb, r) => {
    const owner = thumb.closest(ITEM) || thumb.parentElement || thumb;
    const x = Math.min(Math.max(r.left + 6 + BTN / 2, 0), innerWidth - 1);
    let y = Math.max(r.top + 6, 0);
    for (let i = 0; i < 6 && y + BTN <= r.bottom - 4; i++) {
      const el = document.elementsFromPoint(x, y + 1).find((e) => e !== btn && !btn.contains(e));
      if (!el || owner.contains(el) || el.contains(thumb) || el.closest(PREVIEW)) return y;
      y = Math.max(y + 8, el.getBoundingClientRect().bottom + 6);
    }
    return null;
  };
  const show = (thumb, video) => {
    current = { thumb, video, preview: null };
    btn.classList.remove("inside");
    if (btn.parentElement !== document.body) document.body.appendChild(btn);
    placeBtn();
    requestAnimationFrame(() => btn.classList.add("show"));
  };
  const intoPreview = (el) => {
    if (getComputedStyle(el).position === "static") el.style.position = "relative";
    current.preview = el;
    btn.classList.add("inside");
    btn.style.top = btn.style.left = "";
    if (btn.parentElement !== el) el.appendChild(btn);
    btn.classList.add("show");
  };
  // YouTube's preview, if the pointer is over one: where it is, and its video.
  const previewFor = (el) => {
    const p = el.closest?.(PREVIEW);
    if (!p) return null;
    const a = p.querySelector("a[href*='watch?v='], a[href*='/shorts/']");
    return { el: p.querySelector("#media-container") || p, id: idFromHref(a?.getAttribute("href")) };
  };

  document.addEventListener("mouseover", (e) => {
    const t = e.target;
    if (!(t instanceof Element) || t === btn || btn.contains(t)) return;
    const preview = previewFor(t);
    if (preview) {
      if (!current || (preview.id && preview.id !== current.video.id)) {
        if (!preview.id) return;
        current = { thumb: preview.el, video: { id: preview.id, title: "", channel: "" }, preview: null };
      }
      if (current.preview !== preview.el) intoPreview(preview.el);
      return;
    }
    const thumb = t.closest(THUMB);
    if (!thumb) {
      if (current && !current.thumb.contains(t)) hide();
      return;
    }
    if (current?.thumb === thumb && !current.preview) return;
    const video = videoFromItem(thumb);
    if (video) show(thumb, video);
  }, true);
  // Follow the thumbnail when the page scrolls; notice when a preview closes.
  window.addEventListener("scroll", placeBtn, { capture: true, passive: true });
  window.addEventListener("resize", placeBtn, { passive: true });
  setInterval(() => current && placeBtn(), 250);

  // Keep the click (and the presses before it) from reaching YouTube, which
  // would open the video.
  const swallow = (e) => {
    if (!(e.target instanceof Node) || !btn.contains(e.target)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (e.type === "click" && current) {
      // Re-read now: YouTube recycles rows, so the title may have changed.
      const fresh = current.thumb.isConnected && current.thumb.matches(THUMB) ? videoFromItem(current.thumb) : null;
      yttOpenPlaylistPicker(fresh && fresh.id === current.video.id ? fresh : current.video);
      hide();
    }
  };
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"]) {
    window.addEventListener(type, swallow, true);
  }

  // ─── Right-click menu ───
  // The background asks which video was right-clicked (its menu can't see
  // the page): the link or thumbnail under the pointer, else the video this
  // watch page is playing.
  let lastContextTarget = null;
  document.addEventListener("contextmenu", (e) => { lastContextTarget = e.target; }, true);

  function watchPageVideo() {
    const id = new URLSearchParams(location.search).get("v");
    if (location.pathname !== "/watch" || !id) return null;
    return {
      id,
      title: textIn(document, "ytd-watch-metadata h1") || document.title.replace(/ - YouTube$/, ""),
      channel: textIn(document, "ytd-watch-metadata #channel-name a"),
    };
  }
  function contextVideo(linkUrl, pageUrl) {
    const el = lastContextTarget instanceof Element ? lastContextTarget : null;
    const item = el?.closest(ITEM);
    if (item) {
      const thumb = item.querySelector(THUMB) || item;
      const v = videoFromItem(thumb);
      if (v) return v;
    }
    const preview = el && previewFor(el);
    if (preview?.id) return current?.video.id === preview.id ? current.video : { id: preview.id, title: "", channel: "" };
    const fromLink = idFromHref(linkUrl);
    if (fromLink) {
      const a = el?.closest("a[href]");
      return { id: fromLink, title: a?.getAttribute("title") || a?.textContent?.trim().slice(0, 200) || "", channel: "" };
    }
    // On the player itself (or anywhere else on a watch page): this video.
    return watchPageVideo() || (idFromHref(pageUrl) ? { id: idFromHref(pageUrl), title: "", channel: "" } : null);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.action === "YTT_CONTEXT_VIDEO") {
      sendResponse(contextVideo(msg.linkUrl, msg.pageUrl));
    } else if (msg.action === "YTT_OPEN_PICKER") {
      yttOpenPlaylistPicker(msg.video, { focusNew: msg.focusNew });
      sendResponse(true);
    } else if (msg.action === "YTT_PL_TOAST") {
      yttPlToast(msg.eyebrow, msg.message);
      sendResponse(true);
    }
  });

  // ─── Watch page and YouTube playlists ───
  function pageButton(cls, label) {
    const b = document.createElement("button");
    b.className = `ytt-pl-page-btn ${cls}`;
    b.innerHTML = `${YTT_PL_ICON.add}<span>${label}</span>`;
    return b;
  }

  const watchBtn = pageButton("ytt-pl-watch", "Playlist");
  watchBtn.title = "Save this video to a playlist";
  watchBtn.onclick = (e) => {
    e.stopPropagation();
    const v = watchPageVideo();
    if (v) yttOpenPlaylistPicker(v);
  };

  const saveListBtn = pageButton("ytt-pl-savelist", "Save to Stillwatch");
  saveListBtn.title = "Copy this YouTube playlist into your playlists";

  // Mixes (list ids starting RD) are made for you and have no playlist page
  // to copy, so a mix is saved from the videos in the watch page's panel.
  const isMix = (listId) => !!listId && listId.startsWith("RD");
  const listLabel = () => (isMix(new URLSearchParams(location.search).get("list")) ? "Save mix" : "Save to Stillwatch");
  function panelVideos() {
    const panel =
      document.querySelector("ytd-watch-flexy ytd-playlist-panel-renderer#playlist") ||
      document.querySelector("ytd-playlist-panel-renderer");
    const seen = new Set();
    const videos = [];
    panel?.querySelectorAll("ytd-playlist-panel-video-renderer").forEach((item) => {
      const v = videoFromItem(item.querySelector(THUMB) || item);
      if (v && !seen.has(v.id)) {
        seen.add(v.id);
        videos.push(v);
      }
    });
    const title =
      textIn(panel, "#header-description h3 yt-formatted-string") ||
      textIn(panel, "#header-description .title") ||
      textIn(panel, ".title") ||
      "Mix";
    return { title, videos };
  }

  saveListBtn.onclick = async (e) => {
    e.stopPropagation();
    const listId = new URLSearchParams(location.search).get("list");
    if (!listId || saveListBtn.disabled) return;
    const label = listLabel();
    saveListBtn.disabled = true;
    saveListBtn.querySelector("span").textContent = "Saving…";
    if (isMix(listId)) {
      const { title, videos } = panelVideos();
      const r = videos.length
        ? await yttPlSend({ action: "PLAYLIST_CREATE", name: title, videos })
        : { success: false, error: "Open the mix's list first" };
      saveListBtn.disabled = false;
      saveListBtn.querySelector("span").textContent = label;
      if (!r.success) return yttPlToast("Couldn't save mix", r.error || "Try again");
      return yttPlToast("Mix saved", `${title} (${videos.length} video${videos.length === 1 ? "" : "s"})`);
    }
    const r = await yttPlSend({ action: "PLAYLIST_IMPORT_YT", listId });
    saveListBtn.disabled = false;
    saveListBtn.querySelector("span").textContent = label;
    if (!r.success) return yttPlToast("Couldn't save playlist", r.error || "Try again");
    yttPlToast(
      r.updated ? "Playlist updated" : "Playlist saved",
      r.updated ? `${r.title}: ${r.added} new video${r.added === 1 ? "" : "s"}` : `${r.title} (${r.added} videos)`,
    );
  };

  // The playlist panel's action row (loop, shuffle). A mix's panel has none,
  // so it gets a row of our own under its title.
  function panelHost() {
    const panel = document.querySelector("ytd-watch-flexy ytd-playlist-panel-renderer#playlist");
    if (!panel) return null;
    const own = panel.querySelector(".ytt-pl-panel-row");
    const actions = panel.querySelector("#playlist-action-menu #top-level-buttons-computed");
    if (actions && actions.offsetHeight > 0) {
      own?.remove(); // the panel is reused when the next list loads
      return actions;
    }
    if (own) return own;
    const top = panel.querySelector("#header-top-row");
    if (!top) return null;
    const row = document.createElement("div");
    row.className = "ytt-pl-panel-row";
    top.after(row);
    return row;
  }

  function place() {
    const params = new URLSearchParams(location.search);
    const onWatch = location.pathname === "/watch" && params.get("v");
    const listId = params.get("list");
    // Mixes only from a watch page, where their list is. (Watch later and
    // Liked need the signed-in playlist page, which the import reads too.)
    const savable = listId && (!isMix(listId) || onWatch);

    const row = onWatch && document.querySelector("ytd-watch-metadata #top-level-buttons-computed");
    if (row) {
      if (watchBtn.parentElement !== row) row.appendChild(watchBtn);
      // Icon only when the row runs out of room (narrow windows).
      watchBtn.classList.remove("compact");
      if (row.scrollWidth > row.clientWidth + 1) watchBtn.classList.add("compact");
    } else watchBtn.remove();

    if (savable && (onWatch || location.pathname === "/playlist")) {
      const label = listLabel();
      if (!saveListBtn.disabled && saveListBtn.querySelector("span").textContent !== label) {
        saveListBtn.querySelector("span").textContent = label;
        saveListBtn.title = isMix(listId) ? "Save the videos in this mix as a playlist" : "Copy this YouTube playlist into your playlists";
      }
      // On a watch page it goes in the playlist panel's own action row (next
      // to loop and shuffle), not the crowded row under the video.
      const host = onWatch
        ? panelHost()
        : document.querySelector(
            "ytd-browse[page-subtype='playlist'] yt-flexible-actions-view-model, ytd-browse[page-subtype='playlist'] ytd-playlist-header-renderer #top-level-buttons-computed",
          );
      saveListBtn.classList.toggle("in-panel", !!onWatch);
      if (host) {
        saveListBtn.classList.remove("floating");
        if (saveListBtn.parentElement !== host) host.appendChild(saveListBtn);
      } else if (onWatch) {
        saveListBtn.remove(); // the panel isn't there (yet)
      } else {
        saveListBtn.classList.add("floating");
        if (saveListBtn.parentElement !== document.body) document.body.appendChild(saveListBtn);
      }
    } else {
      saveListBtn.remove();
      document.querySelectorAll(".ytt-pl-panel-row").forEach((r) => r.remove());
    }
  }

  document.addEventListener("yt-navigate-finish", () => setTimeout(place, 300));
  setInterval(() => {
    if (!window.yttContextInvalidated) place();
  }, 1500);
})();
