// === Extension popup: extra views added to the side sheet ===
// popup-bootstrap.js mounts the real side sheet; this file adds header
// buttons and views built from the sheet's own components (list-search-bar,
// history-item, header-pill-btn, section-header):
//   Home, Search (here)    YouTube's home feed, and search; their playlists
//                          and mixes open in the YouTube playlist view
//   Subscriptions          popup-subs.js
//   Playlists              popup-playlists.js
//   Music                  popup-music.js
//   Player (here)          what's playing, and the list it's playing from
// Those files register their views through window.pp (below) before the
// popup mounts.
// The player itself runs in the background (remote-player/), so opening or
// closing the popup never interrupts it; the Player view shows a muted copy
// of the video kept in step with it.

(() => {
  const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => ({}));

  const svg = (body) =>
    `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  const ICONS = {
    search: svg('<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>'),
    music: svg('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'),
    close: svg('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'),
    play: svg('<polygon points="6 3 20 12 6 21 6 3" fill="currentColor"/>'),
    pause: svg('<rect x="6" y="4" width="4" height="16" fill="currentColor"/><rect x="14" y="4" width="4" height="16" fill="currentColor"/>'),
    plus: svg('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'),
    check: svg('<polyline points="20 6 9 17 4 12"/>'),
    skipBack: svg('<polygon points="19 20 9 12 19 4 19 20" fill="currentColor"/><line x1="5" y1="19" x2="5" y2="5"/>'),
    skipFwd: svg('<polygon points="5 4 15 12 5 20 5 4" fill="currentColor"/><line x1="19" y1="5" x2="19" y2="19"/>'),
    // Back / forward 10 seconds: the arrow round, with "10" inside, as on YouTube.
    rewind: svg('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><text x="12.5" y="15.6" text-anchor="middle" font-size="8.5" font-weight="700" font-family="Roboto, Arial, sans-serif" fill="currentColor" stroke="none">10</text>'),
    forward: svg('<path d="M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><text x="11.5" y="15.6" text-anchor="middle" font-size="8.5" font-weight="700" font-family="Roboto, Arial, sans-serif" fill="currentColor" stroke="none">10</text>'),
    volume: svg('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>'),
    volumeOff: svg('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>'),
    external: svg('<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>'),
    stop: svg('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
    thumbUp: svg('<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>'),
    thumbDown: svg('<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>'),
    bookmark: svg('<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>'),
    share: svg('<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>'),
    gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'),
    comment: svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    chevron: svg('<polyline points="6 9 12 15 18 9"/>'),
    refresh: svg('<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>'),
    back: svg('<polyline points="15 18 9 12 15 6"/>'),
    edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
    trash: svg('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'),
    select: svg('<rect x="3" y="3" width="18" height="18" rx="4"/><polyline points="8 12 11 15 16 9"/>'),
    link: svg('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
    shuffle: svg('<polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/>'),
    menu: svg('<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/>'),
    users: svg('<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
    playlistAdd: YTT_PL_ICON.add.replace(/width="18" height="18"/, 'width="20" height="20"'),
    playlists: YTT_PL_ICON.list.replace(/width="18" height="18"/, 'width="20" height="20"'),
    home: svg('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>'),
    mix: svg('<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M10 9v6l5-3z" fill="currentColor"/>'),
    expand: svg('<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>'),
    pip: svg('<rect x="2" y="4" width="20" height="16" rx="2.5"/><rect x="11.5" y="11" width="8" height="6" rx="1.2" fill="currentColor"/>'),
    player: svg('<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M10 9v6l5-3z" fill="currentColor"/>'),
    disc: svg('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>'),
    jump: svg('<path d="M3 17c3 0 3.5-9 7-9s3.5 9 7 9"/><path d="M15 4h6v6"/><path d="m21 4-6 6"/>'),
    queue: svg('<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="15" y2="18"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>'),
  };

  // ─── Helpers ───
  const fmtClock = (s) => {
    s = Math.floor(s || 0);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return `${h ? h + ":" + String(m).padStart(2, "0") : m}:${String(sec).padStart(2, "0")}`;
  };
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const $ = (id) => document.getElementById(id);
  const toast = (eyebrow, message, icon = ICONS.check) => {
    if (typeof window.showActionToast === "function") window.showActionToast({ eyebrow, message, icon, duration: 1800 });
  };
  function iconBtn(icon, title, onClick, extra = "") {
    const b = el("button", `delete-video-btn ${extra}`);
    b.innerHTML = ICONS[icon];
    b.title = title;
    b.addEventListener("click", (e) => { e.stopPropagation(); onClick(b); });
    return b;
  }
  function messageRow(text, spinner) {
    const li = el("li", spinner ? "loading-row" : "empty-row");
    if (spinner) li.append(el("div", "loading-spinner"));
    li.append(el("span", "", text));
    return li;
  }

  // An empty list: icon, title, a line of help, and buttons that do the
  // thing. actions: [{ label, onClick, primary? }]
  function emptyState({ icon, title, text, actions = [] }) {
    const li = el("li", "pp-empty-state");
    const badge = el("span", "pp-empty-icon");
    badge.innerHTML = ICONS[icon] || icon || "";
    li.append(badge, el("p", "pp-empty-title", title));
    if (text) li.append(el("span", "pp-empty-text", text));
    if (actions.length) {
      const row = el("div", "pp-empty-actions");
      for (const a of actions) {
        const b = el("button", `header-pill-btn${a.primary ? "" : " muted"}`, a.label);
        b.addEventListener("click", (e) => { e.stopPropagation(); a.onClick(); });
        row.append(b);
      }
      li.append(row);
    }
    return li;
  }

  // Video row in the sheet's history-item style. Clicking it plays the video
  // (or calls onClick); the hover actions sit in the bottom-right corner.
  // onPlay: another way to play it (Music starts a radio).
  function videoRow(v, actions, onClick, { hideChannel = false, onPlay = play } = {}) {
    const li = el("li", "history-item");
    const wrap = el("div", "popup-thumb-wrap");
    const img = el("img", "history-thumb");
    img.src = v.thumbnail || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`;
    img.loading = "lazy";
    wrap.append(img);
    if (v.length) wrap.append(el("span", "duration", v.length));
    if (v.watched > 0) {
      const bar = el("span", "watched-bar");
      bar.style.setProperty("--watched", `${v.watched}%`);
      wrap.append(bar);
    }
    const info = el("div", "history-info");
    const title = el("span", "video-title", v.title);
    title.title = v.title;
    info.append(title);
    const meta = el("div", "video-meta");
    const sub = el("span", "video-channel", [hideChannel ? "" : v.channel, v.extra].filter(Boolean).join(" · "));
    sub.title = sub.textContent;
    meta.append(sub);
    const acts = el("div", "item-actions");
    const list = actions || defaultActions(v, onPlay);
    list.forEach((a) => acts.append(a));
    sub.style.paddingRight = `${list.length * 28 + 4}px`;
    meta.append(acts);
    info.append(meta);
    li.append(wrap, info);
    li.title = "Play";
    li.addEventListener("click", () => (onClick ? onClick(li) : onPlay(v)));
    return li;
  }
  const defaultActions = (v, onPlay) => [
    iconBtn("play", "Play", () => onPlay(v), "primary"),
    iconBtn("queue", "Add to Up Next", (b) => enqueue(v, b)),
    iconBtn("playlistAdd", "Save to playlist", () => yttOpenPlaylistPicker(v)),
  ];

  async function enqueue(v, button) {
    const r = await send({ action: "PLAYER_ENQUEUE", video: v });
    if (button) {
      button.innerHTML = ICONS.check;
      button.classList.add("primary");
    }
    if (r?.result === "started") toast("Playing", v.title, ICONS.play);
    else if (r?.result === "playing") toast("Already playing", v.title, ICONS.play);
    else toast("Added to Up Next", v.title);
    refreshPlayer();
  }

  // ─── Views ───
  // A view: { name, html, nav?: { title, icon, order }, under?: navName,
  //           title?, bind?(), onShow?(opts) }. Views with `nav` get a header
  // button; `under` views (one playlist, one channel) open beneath one.
  const registry = [];
  const views = {};
  const navBtns = {};
  const viewScroll = popupState.keep("scroll", () => ({ ...viewScroll, ...(inExtra() ? { [activeView()]: popupState.scrollOf(pane) } : {}) })) || {};
  let sidebar;
  let pane;

  // ─── Motion ───
  // Everything moves like the list / cards switch (view-mode.js): the same
  // curve and length. A screen that comes up slides in a little and fades
  // in (from the right going forward, from the left going back); the mini
  // player grows into the Player's video and shrinks back out of it.
  // Reduced motion: no movement at all.
  // Shared with the sheet on YouTube (shared/motion.js).
  const MOTION_EASE = YTT_VIEW_EASE;
  const MOTION_MS = YTT_VIEW_MS;
  const calm = yttCalm;
  let motionReady = false; // not while the popup opens on its last screen
  let navBack = false; // the switch under way is a step back
  let skipSlide = false; // the Player is growing out of the mini player instead
  function slideIn(elm, { rise = false } = {}) {
    if (!elm || calm() || !motionReady) return;
    if (skipSlide) {
      elm.getAnimations().forEach((a) => a.cancel());
      const fade = [{ opacity: 0 }, { opacity: 1 }];
      // The video is growing out of the mini player: everything else on the
      // screen fades in around it (fading the screen would hide the video).
      const stage = $("pp-stage");
      const around = (box) => [...box.children].flatMap((c) => (c === stage ? [] : c.contains(stage) ? around(c) : [c]));
      around(elm).forEach((c) => c.animate(fade, { duration: MOTION_MS, easing: "ease-out" }));
      return;
    }
    yttSlideIn(elm, { back: navBack, rise });
  }
  // Play an element from the box it was in (`from`) to where it is now.
  function flipFrom(elm, from) {
    const to = elm?.getBoundingClientRect();
    if (!from || !to?.width || !to.height || calm()) return false;
    elm.getAnimations().forEach((a) => a.cancel());
    elm.animate(
      [
        { transformOrigin: "0 0", transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
        { transformOrigin: "0 0", transform: "none" },
      ],
      { duration: MOTION_MS, easing: MOTION_EASE },
    );
    return true;
  }

  const registerView = (def) => registry.push(def);

  // Where the back arrow goes: the screens you came through, popup views and
  // the sheet's own views alike.
  const backStack = popupState.keep("back", () => backStack) || [];
  const inExtra = () => sidebar.classList.contains("popup-extra");
  const screenNow = () =>
    sidebar.classList.contains("popup-extra")
      ? { view: activeView() }
      : { sheet: window.yttActiveSheetView?.() || "history" };
  function rememberScreen() {
    const now = screenNow();
    const last = backStack.at(-1);
    if (last && last.view === now.view && last.sheet === now.sheet) return;
    backStack.push(now);
    if (backStack.length > 20) backStack.shift();
  }
  function goBack() {
    // Skip entries that are where we already are.
    let prev = backStack.pop();
    while (prev?.view && prev.view === activeView() && sidebar.classList.contains("popup-extra")) prev = backStack.pop();
    if (prev?.view) return showView(prev.view, { back: true });
    showSheet({ back: true });
    window.switchView?.(prev?.sheet || "history");
  }
  const activeView = () => Object.keys(views).find((n) => views[n].classList.contains("active"));
  const isActive = (name) => !!views[name]?.classList.contains("active");

  function showView(name, opts = {}) {
    const def = registry.find((d) => d.name === name);
    if (!def || !sidebar) return;
    const morph = videoBoxes();
    navBack = !!opts.back;
    const from = activeView();
    if (!opts.back && !(inExtra() && from === name)) rememberScreen();
    if (!inExtra()) window.yttSheetScroll.leave();
    else if (from) viewScroll[from] = popupState.scrollOf(pane);
    sidebar.classList.add("popup-extra");
    sidebar.querySelectorAll(".header-actions button.active").forEach((b) => b.classList.remove("active"));
    navBtns[def.nav ? name : def.under]?.classList.add("active");
    Object.entries(views).forEach(([n, v]) => v.classList.toggle("active", n === name));
    $("view-title-text").textContent = opts.title || def.title || def.nav?.title || "";
    // Every popup view has a back arrow: one playlist or channel goes up to
    // its list; the others go back to wherever you came from.
    const back = $("pp-head-back");
    back.classList.remove("hidden");
    back.title = def.under ? def.backTitle || "Back" : "Back";
    back.onclick = () => (def.under ? showView(def.under, { back: true }) : goBack());
    // The views share one scroll pane: each keeps its own spot, unless it's
    // opened fresh (a different playlist or channel).
    popupState.scrollTo(pane, opts.fresh ? 0 : viewScroll[name] || 0);
    def.onShow?.(opts);
    feeds.forEach((f) => f.maybeLoadMore());
    updateMini();
    playMorph(morph);
  }
  // ─── Header menu ───
  // The header holds the title and one button: a menu of every view (the
  // sheet's own and the popup's). Each has a shortcut, remappable on the
  // Hotkeys page; they're shown in the menu and work while the popup is open.
  // A string starts a group: its label, with a divider above every group
  // but the first.
  const MENU = [
    "YouTube",
    { label: "Home", view: "home", bind: "navBrowse" },
    { label: "Search", view: "search", bind: "navSearch" },
    { label: "Subscriptions", view: "subs", bind: "navSubscriptions" },
    { label: "Playlists", view: "playlists", bind: "navPlaylists" },
    { label: "Music", view: "music", bind: "navMusic" },
    { label: "Player", view: "player", bind: "navPlayer" },
    "Stillwatch",
    { label: "Watch History", icon: icons.history, bind: "navHistory", sheetBtn: "nav-history" },
    { label: "Analytics", icon: icons.analytics, bind: "navAnalytics", sheetBtn: "nav-analytics" },
    { label: "Channels", icon: icons.users, bind: "navChannels", sheetView: "channel-distribution" },
    { label: "Backup & Restore", icon: icons.backup, bind: "navBackup", sheetBtn: "nav-backup" },
    { label: "Settings", icon: icons.settings, bind: "navSettings", sheetBtn: "nav-settings" },
    { label: "Hotkeys", icon: icons.keyboard, bind: "navShortcuts", sheetView: "keybinds" },
  ];
  const sheetViewShown = (id) => {
    const v = $(`${id}-view`);
    return !!v && v.style.display !== "none" && getComputedStyle(v).display !== "none";
  };
  function openMenuItem(item) {
    if (item.view) return showView(item.view);
    showSheet();
    if (item.sheetBtn) $(item.sheetBtn)?.click();
    else window.switchView?.(item.sheetView);
  }
  function itemIsActive(item) {
    const extra = sidebar.classList.contains("popup-extra");
    if (item.view) return extra && (isActive(item.view) || registry.find((d) => d.name === activeView())?.under === item.view);
    if (extra) return false;
    return item.sheetBtn ? !!$(item.sheetBtn)?.classList.contains("active") && !MENU.some((m) => m?.sheetView && sheetViewShown(m.sheetView)) : sheetViewShown(item.sheetView);
  }

  let menuWrap = null;
  function buildNavMenu(actions, close) {
    menuWrap = el("div", "custom-dropdown open-down pp-nav-menu");
    const trigger = el("button", "nav-btn");
    trigger.id = "pp-menu-btn";
    const menu = el("div", "dropdown-menu");
    // The items scroll in a box of their own, inside the menu's padding, so
    // the scrollbar stays clear of the menu's rounded border.
    const list = el("div", "pp-menu-list");
    menu.append(list);
    menuWrap.append(trigger, menu);
    actions.insertBefore(menuWrap, close);
    trigger.innerHTML = ICONS.menu;

    const render = () => {
      trigger.title = `All views${keybindSettings.openMenu ? ` (${keybindSettings.openMenu})` : ""}`;
      list.replaceChildren(
        ...MENU.map((item) => {
          if (typeof item === "string") {
            const head = el("div", "pp-menu-head", item);
            head.setAttribute("role", "presentation");
            return head;
          }
          const b = el("button", "dropdown-item");
          b.innerHTML = item.icon || ICONS[registry.find((d) => d.name === item.view)?.nav.icon] || "";
          b.append(el("span", "", item.label));
          const key = keybindSettings[item.bind];
          if (key) b.append(el("span", "pp-key", key));
          if (item.view === "player" && navBtns.player?.classList.contains("is-playing")) b.classList.add("is-playing");
          b.classList.toggle("active", itemIsActive(item));
          b.addEventListener("click", () => {
            closeMenu();
            openMenuItem(item);
          });
          return b;
        }),
      );
    };
    const closeMenu = () => menuWrap.classList.remove("open");
    menuWrap.toggle = () => {
      if (menuWrap.classList.contains("open")) return closeMenu();
      render();
      list.scrollTop = 0; // always opens at the top of the list
      // Stop short of the popup's bottom edge; the rest scrolls inside.
      // (The limit counts the menu's padding and border: border-box.)
      // It opens 12px below the button itself (with its ring), whatever the
      // size of the box around it.
      const wrapTop = menuWrap.getBoundingClientRect().top;
      const top = trigger.getBoundingClientRect().bottom + 12;
      menu.style.top = `${top - wrapTop}px`;
      const viewH = Math.min(window.innerHeight, document.documentElement.clientHeight);
      menu.style.maxHeight = `${Math.max(120, viewH - top - 12)}px`;
      menuWrap.classList.add("open");
    };
    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      menuWrap.toggle();
    });
    document.addEventListener("click", (e) => {
      if (!menuWrap.contains(e.target)) closeMenu();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeMenu();
    });

    // Shortcuts. The sheet's own listener (shortcuts.js) only runs on YouTube.
    window.addEventListener("keydown", (e) => {
      if (typeof isRecording !== "undefined" && isRecording) return; // remapping
      const t = e.target;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) return;
      if (matchesKeybind(e, keybindSettings.openMenu)) {
        e.preventDefault();
        return menuWrap.toggle();
      }
      // Floating Mode, as on YouTube: the Player's picture in its own window.
      if (matchesKeybind(e, keybindSettings.toggleFloating)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return toggleFloating();
      }
      const item = MENU.find((m) => typeof m === "object" && matchesKeybind(e, keybindSettings[m.bind]));
      if (!item) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closeMenu();
      openMenuItem(item);
    }, true);
  }

  function showSheet(opts = {}) {
    const morph = videoBoxes();
    navBack = !!opts.back;
    if (!opts.back && sidebar.classList.contains("popup-extra")) rememberScreen();
    $("pp-head-back")?.classList.add("hidden");
    const leaving = inExtra();
    if (leaving) viewScroll[activeView()] = popupState.scrollOf(pane);
    sidebar.classList.remove("popup-extra");
    if (leaving) window.yttSheetScroll.enter();
    Object.values(navBtns).forEach((b) => b.classList.remove("active"));
    updateMini();
    playMorph(morph);
  }

  // Whatever changes the screen (our views, the sheet's own, links inside
  // them, back), the screen that comes up slides in. Watched rather than
  // wired into each switch, so none is missed.
  function watchScreens() {
    const sheetViews = [...sidebar.querySelectorAll(".stats-body > [id$='-view']")];
    const screenNow = () =>
      inExtra() ? views[activeView()] : sheetViews.find((v) => v.style.display !== "none" && getComputedStyle(v).display !== "none");
    let shown = screenNow();
    // The Player's tabs (Up Next / Comments) fade up the same way.
    const tabs = ["pp-queue-section", "pp-comments"].map((id) => $(id)).filter(Boolean);
    const obs = new MutationObserver((records) => {
      const now = screenNow();
      if (now && now !== shown) {
        slideIn(now);
        if (motionReady) yttFadeTitle($("view-title-text"));
      } else {
        for (const r of records) {
          if (tabs.includes(r.target) && r.oldValue?.includes("tab-off") && !r.target.classList.contains("tab-off")) slideIn(r.target, { rise: true });
        }
      }
      shown = now;
      navBack = false;
      skipSlide = false;
    });
    obs.observe(sidebar, { attributes: true, attributeFilter: ["class"] });
    Object.values(views).forEach((v) => obs.observe(v, { attributes: true, attributeFilter: ["class"] }));
    sheetViews.forEach((v) => obs.observe(v, { attributes: true, attributeFilter: ["style"] }));
    tabs.forEach((t) => obs.observe(t, { attributes: true, attributeFilter: ["class"], attributeOldValue: true }));
    // The sheet's own back arrow steps back too.
    $("view-back-btn")?.addEventListener("click", () => (navBack = true), true);
    setTimeout(() => (motionReady = true), 600);
  }

  function mount(sb) {
    sidebar = sb;
    const actions = sidebar.querySelector(".header-actions");
    const close = $("close-stats");
    for (const def of registry.filter((d) => d.nav).sort((a, b) => a.nav.order - b.nav.order)) {
      const b = el("button", "nav-btn");
      b.id = `nav-${def.name}`;
      b.title = def.nav.title;
      // With its shortcut, as in the menu (read on hover: it can be remapped).
      b.addEventListener("mouseenter", () => {
        const key = keybindSettings[MENU.find((m) => m?.view === def.name)?.bind];
        b.title = key ? `${def.nav.title} (${key})` : def.nav.title;
      });
      b.innerHTML = ICONS[def.nav.icon];
      b.addEventListener("click", () => showView(def.name));
      actions.insertBefore(b, close);
      navBtns[def.name] = b;
    }
    buildNavMenu(actions, close);

    // Back arrow in the header, before the title (the sheet's own back button
    // belongs to its views and stays hidden on ours).
    const headBack = el("button", "icon-back-btn hidden");
    headBack.id = "pp-head-back";
    headBack.innerHTML = ICONS.back;
    $("view-title-text").before(headBack);

    // Views, in their own scroll pane next to the sheet's.
    const area = el("div", "gs-area popup-extra-area");
    pane = el("div", "popup-views");
    pane.innerHTML = registry.map((d) => `<section class="popup-view" data-view="${d.name}">${d.html}</section>`).join("");
    area.append(pane);
    sidebar.append(area);
    pane.querySelectorAll(".popup-view").forEach((v) => (views[v.dataset.view] = v));
    pane.addEventListener("scroll", () => feeds.forEach((f) => f.maybeLoadMore()), { passive: true });

    // Returning to any of the sheet's own views leaves ours.
    ["nav-history", "nav-analytics", "nav-backup", "nav-settings"].forEach((id) =>
      $(id)?.addEventListener("click", showSheet, true),
    );

    registry.forEach((d) => d.bind?.());
    watchScreens();
    window.yttPopupPanes = [sidebar.querySelector(".stats-body"), pane];
    document.dispatchEvent(new CustomEvent("ytt-popup-panes", { detail: window.yttPopupPanes }));

    // The popup opens on the screen it was closed on; the first time, Home.
    // Its back arrow goes to Watch History.
    const typed = popupState.keep("typed", () =>
      Object.fromEntries([...pane.querySelectorAll("input[type=text]")].filter((i) => i.value).map((i) => [i.id, i.value])),
    );
    for (const [id, text] of Object.entries(typed || {})) {
      if (!$(id)) continue;
      $(id).value = text;
      $(id).dispatchEvent(new Event("input"));
    }
    const last = popupState.keep("screen", screenNow);
    window.yttSheetScroll.enter();
    if (!last?.sheet) showView(views[last?.view] ? last.view : "home", { back: true });
    popupState.start();
  }

  // ─── Feeds: lists of videos that load more as you scroll ───
  // The first batch comes from a youtube.com page, later ones from YouTube's
  // API with the continuation token the last batch ended with. Playlists and
  // mixes come along as playlist cards. With `chipsId` the page's filter chips
  // (All, Music, Gaming...) show over the list; picking one reloads the list
  // with YouTube's own filter. `source` reads the lists: ytData, or ytMusic.
  const feeds = [];
  const seenKey = (v) => (v.kind === "playlist" ? "pl:" + v.id : v.id);
  function makeFeed({ listId, view, chipsId, decorate = (v) => v, hideChannel = false, onPlay, onBusy, onChange, pick = (d) => d.contents || d, source = ytData }) {
    let f = null;
    let gen = 0;
    const list = () => $(listId);
    const rows = (items) =>
      items.map((v) => (v.kind === "playlist" ? playlistCard(v) : videoRow(v, undefined, undefined, { hideChannel, onPlay })));
    const collect = (root, seen) =>
      source.collectVideos(root, seen, { playlists: true }).map((v) => (v.kind === "playlist" ? v : decorate(v)));
    const emptyNode = (e) => (typeof e === "function" ? e() : messageRow(e || "Nothing here."));

    // The filter chips, minus Shorts (blocked anyway, and they'd show nothing).
    function renderChips() {
      const bar = chipsId && $(chipsId);
      if (!bar) return;
      const chips = (f?.chips || []).filter((c) => !/^shorts$/i.test(c.text));
      bar.classList.toggle("hidden", chips.length < 2);
      bar.replaceChildren(
        ...chips.map((c) => {
          const b = el("button", `pp-fchip${c.selected ? " on" : ""}`, c.text);
          b.type = "button";
          b.setAttribute("aria-pressed", String(!!c.selected));
          b.addEventListener("click", () => pickChip(c));
          return b;
        }),
      );
      const on = bar.querySelector(".pp-fchip.on");
      if (on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = on.offsetLeft - bar.clientWidth / 2 + on.offsetWidth / 2;
    }

    // Fetch a first batch (a page, or a chip's filtered list) into a fresh f.
    async function first(next, fetchFirst) {
      const g = ++gen;
      f = next;
      onBusy?.(true);
      renderChips();
      list().replaceChildren(messageRow("Loading...", true));
      viewScroll[view] = 0;
      if (pane && isActive(view)) popupState.scrollTo(pane, 0);
      try {
        const { root, cfg, chips } = await fetchFirst();
        if (g !== gen) return;
        const items = root ? collect(root, f.seen) : [];
        f.items.push(...items);
        f.token = root && source.nextToken(root);
        if (cfg) f.cfg = cfg;
        if (chips?.length) f.chips = chips;
        renderChips();
        list().replaceChildren(...(items.length ? rows(items) : f.token ? [] : [emptyNode(f.opts.emptyText)]));
      } catch {
        if (g === gen) list().replaceChildren(messageRow("Couldn't reach YouTube."));
      } finally {
        if (g === gen) {
          f.loading = false;
          onBusy?.(false);
          onChange?.(f);
          maybeLoadMore();
        }
      }
    }
    const fresh = (opts, extra = {}) => ({ opts, token: null, cfg: null, chips: [], items: [], seen: new Set(), loading: true, ...extra });

    // opts: { url, endpoint, title?, emptyText? (text, or () => element), query? }
    function load(opts) {
      return first(fresh(opts), async () => {
        const { data, cfg } = await source.fetchPage(opts.url);
        return { root: data && pick(data), cfg, chips: data ? source.collectChips(data) : [] };
      });
    }

    function pickChip(chip) {
      const base = f;
      if (!base || chip.selected) return;
      // "All" often has no filter of its own: it's the page as it came.
      if (!(chip.token || chip.body) || !base.cfg) return load(base.opts);
      const chips = base.chips.map((c) => ({ ...c, selected: c === chip }));
      return first(fresh(base.opts, { cfg: base.cfg, chips }), async () => {
        const data = await source.api(base.cfg, chip.endpoint, chip.body || { continuation: chip.token });
        // The reply's own chips know which one is on (and carry fresh tokens).
        const next = source.collectChips(data);
        return { root: data, chips: next.some((c) => c.selected) ? next : chips };
      });
    }

    async function loadMore() {
      const cur = f;
      if (!cur || cur.loading || !cur.token) return;
      cur.loading = true;
      const spinner = messageRow("", true);
      list().append(spinner);
      let added = 0;
      try {
        const data = await source.fetchMore(cur.cfg, cur.opts.endpoint, cur.token);
        if (cur !== f) return;
        const items = collect(data, cur.seen);
        cur.token = source.nextToken(data);
        added = items.length;
        cur.items.push(...items);
        list().append(...rows(items));
      } catch {
        if (cur === f) cur.token = null;
      } finally {
        spinner.remove();
        if (cur === f) {
          cur.loading = false;
          if (!list().querySelector(".history-item") && !cur.token) list().replaceChildren(emptyNode(cur.opts.emptyText));
          // A batch of only Shorts or repeats adds nothing; keep going until
          // the list fills, but give up after a few empty ones in a row.
          cur.dry = added ? 0 : (cur.dry || 0) + 1;
          if (cur.dry >= 5) cur.token = null;
          onChange?.(cur);
          maybeLoadMore();
        }
      }
    }

    function maybeLoadMore() {
      if (!pane || !isActive(view) || !f?.token || f.loading) return;
      if (pane.scrollHeight - pane.scrollTop - pane.clientHeight < 600) loadMore();
    }

    // Show a saved feed again, without fetching.
    function restore(saved) {
      gen++;
      f = { ...saved, chips: saved.chips || [], seen: new Set(saved.items.map(seenKey)), loading: false };
      renderChips();
      list().replaceChildren(...rows(f.items));
      maybeLoadMore();
    }

    // Back to nothing (Search before you search).
    function reset() {
      gen++;
      f = null;
      onBusy?.(false);
      renderChips();
      list().replaceChildren();
    }

    // Reload what's shown, with the chip that's picked.
    function refresh() {
      if (!f) return;
      const chip = f.chips.find((c) => c.selected);
      const firstChip = f.chips.find((c) => !/^shorts$/i.test(c.text));
      if (chip && chip !== firstChip && (chip.token || chip.body)) {
        chip.selected = false;
        return pickChip(chip);
      }
      return load(f.opts);
    }

    const feed = {
      load,
      restore,
      reset,
      refresh,
      maybeLoadMore,
      get state() { return f; },
    };
    feeds.push(feed);
    return feed;
  }

  // Drag a row of chips sideways with the mouse (touch already scrolls it);
  // the wheel scrolls it too. A drag doesn't count as a click on a chip.
  // { wheel: false }: leave the wheel to the page (a shelf of cards the
  // page scrolls past).
  function dragScroll(row, { wheel = true } = {}) {
    let start = null;
    let moved = false;
    row.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || row.scrollWidth <= row.clientWidth) return;
      start = { x: e.clientX, left: row.scrollLeft, id: e.pointerId };
      moved = false;
    });
    row.addEventListener("pointermove", (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      if (!moved && Math.abs(dx) < 5) return;
      if (!moved) {
        moved = true;
        row.setPointerCapture(e.pointerId);
        row.classList.add("dragging");
      }
      row.scrollLeft = start.left - dx;
    });
    const end = () => {
      start = null;
      row.classList.remove("dragging");
    };
    row.addEventListener("pointerup", end);
    row.addEventListener("pointercancel", end);
    row.addEventListener("click", (e) => {
      if (moved) {
        e.stopPropagation();
        e.preventDefault();
        moved = false;
      }
    }, true);
    if (wheel) row.addEventListener("wheel", (e) => {
      if (row.scrollWidth <= row.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const before = row.scrollLeft;
      row.scrollLeft += e.deltaY;
      if (row.scrollLeft !== before) e.preventDefault();
    }, { passive: false });
  }

  // ─── YouTube playlists and mixes in a feed ───
  // A card like the Playlists view's: the first video's picture with the
  // count over it. Opening it lists its videos; Play all plays it through.
  function playlistCard(p) {
    const li = el("li", "history-item pp-pl-row pp-yt-pl");
    const wrap = el("div", "popup-thumb-wrap pp-pl-art");
    const img = el("img", "history-thumb");
    img.src = p.thumbnail || (p.firstVideo ? `https://i.ytimg.com/vi/${p.firstVideo}/mqdefault.jpg` : "");
    img.loading = "lazy";
    wrap.append(img);
    const count = el("span", "pp-pl-count");
    count.innerHTML = p.mix ? ICONS.mix : ICONS.playlists;
    count.append(el("b", "", p.mix ? "Mix" : (p.count || "").replace(/\s*videos?$/i, "") || "List"));
    wrap.append(count);
    const info = el("div", "history-info");
    const title = el("span", "video-title", p.title);
    title.title = p.title;
    const meta = el("div", "video-meta");
    const sub = el("span", "video-channel", [p.channel, p.mix ? "Mix" : p.count ? p.count : "Playlist"].filter(Boolean).join(" · "));
    sub.title = sub.textContent;
    const acts = el("div", "item-actions");
    acts.append(
      iconBtn("play", "Play all", () => playYtList(p), "primary"),
      iconBtn("shuffle", "Shuffle", () => playYtList(p, { shuffle: true })),
      iconBtn("playlistAdd", "Save to playlist", () => saveYtList(p)),
    );
    sub.style.paddingRight = "88px";
    meta.append(sub, acts);
    info.append(title, meta);
    li.append(wrap, info);
    li.title = "Open playlist";
    li.addEventListener("click", () => openYtList(p));
    return li;
  }

  // Where a list's videos are: a mix only exists beside a playing video.
  const ytListUrl = (p) =>
    p.mix && p.firstVideo
      ? `https://www.youtube.com/watch?v=${encodeURIComponent(p.firstVideo)}&list=${encodeURIComponent(p.id)}`
      : `https://www.youtube.com/playlist?list=${encodeURIComponent(p.id)}`;
  const ytListPick = (d) => d.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents || d.contents || d;

  const YL_KEY = "ytt_popup_ytlist";
  let ytList = popupState.keep("ytList", () => ytList) || null; // the one open in the "ytlist" view
  const ytFeed = makeFeed({
    listId: "pp-yl-videos",
    view: "ytlist",
    decorate: (v) => ({ ...v, channel: v.channel || ytList?.channel || "" }),
    onBusy: (busy) => $("pp-yl-refresh").classList.toggle("spinning", busy),
    onChange: (f) => saver(YL_KEY)(f),
    pick: (d) => ytListPick(d),
  });
  const loadYtList = () => ytFeed.load({ url: ytListUrl(ytList), endpoint: "browse", emptyText: "This playlist is empty or private." });

  function openYtList(p) {
    const isFresh = ytList?.id !== p.id;
    ytList = p;
    showView("ytlist", { fresh: isFresh });
    if (isFresh) loadYtList();
  }

  const shuffled = (a) => {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  // A YouTube playlist's videos: what's loaded if it's the open one,
  // otherwise read it (up to a few hundred videos). null if that failed.
  // (quiet: no toasts; errors are thrown for the caller to show.)
  const loadedYtList = (p, whole) => {
    const open = ytList?.id === p.id ? (ytFeed.state?.items || []).filter((v) => v.kind !== "playlist") : [];
    // Saving wants the whole list, not just the part scrolled into view.
    return open.length && (!whole || p.mix || !ytFeed.state?.token) ? open : null;
  };
  async function ytListVideos(p, { whole = false, quiet = false } = {}) {
    const open = loadedYtList(p, whole);
    if (open) return open;
    if (quiet) {
      if (p.mix) {
        const { data } = await ytData.fetchPage(ytListUrl(p));
        return data ? ytData.collectVideos(ytListPick(data)) : [];
      }
      return (await ytData.fetchPlaylist(p.id, whole ? 60 : 5)).videos;
    }
    toast("Loading playlist", p.title || "", ICONS.playlists);
    try {
      if (p.mix) {
        const { data } = await ytData.fetchPage(ytListUrl(p));
        return data ? ytData.collectVideos(ytListPick(data)) : [];
      }
      return (await ytData.fetchPlaylist(p.id, whole ? 60 : 5)).videos;
    } catch (e) {
      toast("Couldn't load playlist", e.message || "Try again", ICONS.close);
      return null;
    }
  }

  // Save a YouTube playlist or mix to our playlists: the usual picker, for
  // all its videos (tick an existing playlist, or start a new one). It opens
  // at once and reads the videos inside, if they aren't loaded already.
  function saveYtList(p) {
    const tidy = (videos) => videos.map(({ id, title, channel, length }) => ({ id, title, channel: channel || p.channel || "", length }));
    const kind = p.mix ? "Mix" : "Playlist";
    const describe = (list) => [kind, `${list.length} video${list.length === 1 ? "" : "s"}`, p.channel].filter(Boolean).join(" · ");
    const loaded = loadedYtList(p, true);
    const firstId = p.firstVideo || loaded?.[0]?.id;
    if (!firstId) return toast("Nothing to save", "This playlist is empty or private", ICONS.close);
    yttOpenPlaylistPicker({
      id: firstId,
      title: p.title || "YouTube playlist",
      channel: loaded ? describe(loaded) : [kind, p.mix ? "" : p.count, p.channel].filter(Boolean).join(" · "),
      ...(loaded ? { videos: tidy(loaded) } : { load: async () => tidy(await ytListVideos(p, { whole: true, quiet: true })) }),
      describe,
    });
  }

  // Play a YouTube playlist.
  async function playYtList(p, { shuffle = false, index = 0 } = {}) {
    let videos = await ytListVideos(p);
    if (!videos) return;
    if (!videos.length) return toast("Nothing to play", "This playlist is empty or private", ICONS.close);
    if (shuffle) {
      videos = shuffled(videos);
      index = 0;
    }
    const list = videos.map(({ id, title, channel, length }) => ({ id, title, channel: channel || p.channel || "", length }));
    await send({ action: "PLAYER_PLAY_LIST", videos: list, index, source: { id: `yt:${p.id}`, name: p.title || "YouTube playlist", mix: !!p.mix } });
    showView("player");
    refreshPlayer();
  }

  registerView({
    name: "ytlist",
    get title() { return ytList?.title || "Playlist"; },
    html: `
      <div class="pp-view-head">
        <h3 class="pp-view-title"><span id="pp-yl-name" class="pp-view-name"></span><span id="pp-yl-meta" class="header-period-tag"></span></h3>
        <div class="pp-tools">
          ${yttViewToggleHTML()}
          <button type="button" class="delete-video-btn popup-refresh" id="pp-yl-save" title="Save to your playlists">${ICONS.playlistAdd}</button>
          <button type="button" class="delete-video-btn popup-refresh" id="pp-yl-refresh" title="Refresh">${ICONS.refresh}</button>
        </div>
      </div>
      <div class="popup-pill-row pp-pl-play">
        <button class="header-pill-btn" id="pp-yl-playall">Play all</button>
        <button class="header-pill-btn muted" id="pp-yl-shuffle">Shuffle</button>
      </div>
      <ul id="pp-yl-videos" class="popup-list ytt-cardable"></ul>`,
    onShow() {
      if (!ytList) return;
      $("pp-yl-name").textContent = ytList.title || "Playlist";
      $("pp-yl-meta").textContent = ytList.mix ? "Mix" : ytList.count || "Playlist";
      if (!ytFeed.state) restoreFeed(YL_KEY, ytFeed, loadYtList, null, (saved) => saved.opts.url === ytListUrl(ytList));
    },
    bind() {
      $("pp-yl-playall").addEventListener("click", () => ytList && playYtList(ytList));
      $("pp-yl-shuffle").addEventListener("click", () => ytList && playYtList(ytList, { shuffle: true }));
      $("pp-yl-refresh").addEventListener("click", () => ytFeed.refresh());
      $("pp-yl-save").addEventListener("click", () => ytList && saveYtList(ytList));
      // A video in the list plays the list from there.
      $("pp-yl-videos").addEventListener("click", (e) => {
        const row = e.target.closest(".history-item");
        if (!row || e.target.closest(".item-actions") || !ytList) return;
        e.stopPropagation();
        const i = [...$("pp-yl-videos").querySelectorAll(".history-item")].indexOf(row);
        if (i >= 0) playYtList(ytList, { index: i });
      }, true);
    },
  });

  // ─── Home and Search ───
  // Home is YouTube's home page: your recommendations, with its filter chips
  // and a search box. Search is its own page: empty until you search, then the
  // results with their chips. Each is kept for the browser session, so
  // reopening the popup shows the same list at the same spot; refresh gets a
  // new one.
  const HOME_KEY = "ytt_popup_home";
  const SEARCH_KEY = "ytt_popup_search";
  const saver = (key) => (f) => {
    if (!f.items.length) return;
    const { token, cfg, chips, items } = f;
    // A function (Home's empty state) can't be stored; it's put back on restore.
    const opts = { ...f.opts, emptyText: typeof f.opts.emptyText === "string" ? f.opts.emptyText : undefined };
    chrome.storage.session.set({ [key]: { opts, token, cfg, chips, items } }).catch(() => {});
  };

  const homeEmpty = () =>
    emptyState({
      icon: "home",
      title: "No recommendations",
      text: "YouTube shows recommendations when you're signed in and have some watch history. You can still search.",
      actions: [
        { label: "Search YouTube", primary: true, onClick: () => { showView("search"); $("pp-search-input").focus(); } },
        { label: "Open YouTube", onClick: () => chrome.tabs.create({ url: "https://www.youtube.com/" }) },
      ],
    });
  const home = makeFeed({
    listId: "pp-home",
    view: "home",
    chipsId: "pp-home-chips",
    onBusy: (busy) => $("pp-home-refresh").classList.toggle("spinning", busy),
    onChange: saver(HOME_KEY),
  });
  const loadHome = () => home.load({ url: "https://www.youtube.com/", endpoint: "browse", emptyText: homeEmpty });

  const results = makeFeed({
    listId: "pp-results",
    view: "search",
    chipsId: "pp-search-chips",
    onBusy: (busy) => $("pp-refresh").classList.toggle("spinning", busy),
    onChange: saver(SEARCH_KEY),
  });
  function setSearchMode(q) {
    $("pp-search-idle").classList.toggle("hidden", !!q);
    $("pp-search-head").classList.toggle("hidden", !q);
    $("pp-results-title").textContent = q ? `Results for "${q}"` : "";
    $("pp-search-input").value = q || "";
    $("pp-search-clear").style.display = q ? "flex" : "none";
  }
  function search(q) {
    // A playlist link saves the playlist instead.
    if (ytData.playlistIdFrom(q) && /list=|^(PL|OL|UU|FL|LL)/.test(q)) return window.pp.importPlaylist?.(q);
    if (!isActive("search")) showView("search");
    setSearchMode(q);
    results.load({ url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, endpoint: "search", query: q, emptyText: "No results." });
  }
  function clearSearch() {
    results.reset();
    setSearchMode("");
    chrome.storage.session.remove(SEARCH_KEY).catch(() => {});
    $("pp-search-input").focus();
  }

  // Reopening the popup: the saved lists, if any (and `fits`, if given).
  const restored = {};
  async function restoreFeed(key, feed, fallback, onSaved, fits = () => true) {
    if (restored[key]) return;
    restored[key] = true;
    const saved = (await chrome.storage.session.get(key).catch(() => ({})))[key];
    if (feed.state) return;
    if (!saved?.items?.length || !saved.opts || !fits(saved)) return fallback?.();
    onSaved?.(saved);
    feed.restore(saved);
  }

  // The search page before you search: a picture and a hint.
  const SEARCH_ART = `
    <svg class="pp-idle-art" viewBox="0 0 220 160" fill="none" aria-hidden="true">
      <ellipse cx="110" cy="146" rx="78" ry="8" class="pp-art-shadow"/>
      <rect x="28" y="22" width="132" height="92" rx="14" class="pp-art-card"/>
      <rect x="40" y="34" width="108" height="56" rx="8" class="pp-art-screen"/>
      <path d="M86 50.5v23l20-11.5z" class="pp-art-accent"/>
      <rect x="40" y="98" width="70" height="6" rx="3" class="pp-art-line"/>
      <rect x="116" y="98" width="32" height="6" rx="3" class="pp-art-line soft"/>
      <rect x="52" y="6" width="92" height="10" rx="5" class="pp-art-line soft"/>
      <circle cx="156" cy="96" r="26" class="pp-art-lens"/>
      <circle cx="156" cy="96" r="17" class="pp-art-glass"/>
      <path d="M148 89a10 10 0 0 1 9-5" class="pp-art-shine"/>
      <path d="M175 115l17 17" class="pp-art-handle"/>
      <circle cx="22" cy="52" r="4" class="pp-art-dot"/>
      <circle cx="196" cy="40" r="3" class="pp-art-dot"/>
      <path d="M190 64l4 4m0-4l-4 4" class="pp-art-spark"/>
      <path d="M14 98l4 4m0-4l-4 4" class="pp-art-spark"/>
    </svg>`;

  registerView({
    name: "home",
    nav: { title: "Home", icon: "home", order: 10 },
    html: `
      <div class="ytt-search-row">
        <form id="pp-home-form" class="list-search-bar">
          <span class="list-search-icon">${ICONS.search}</span>
          <input id="pp-home-input" class="list-search-input" type="text" placeholder="Search YouTube..." autocomplete="off" spellcheck="false">
        </form>
        ${yttViewToggleHTML()}
      </div>
      <div id="pp-home-chips" class="pp-fchips hidden"></div>
      <div class="pp-view-head">
        <h3 class="pp-view-title"><span class="pp-view-name">Recommended</span></h3>
        <div class="pp-tools">
          <button type="button" id="pp-home-refresh" class="delete-video-btn popup-refresh" title="Refresh">${ICONS.refresh}</button>
        </div>
      </div>
      <ul id="pp-home" class="popup-list ytt-cardable"></ul>`,
    onShow() {
      if (!home.state) restoreFeed(HOME_KEY, home, loadHome, (saved) => (saved.opts.emptyText = homeEmpty));
    },
    bind() {
      dragScroll($("pp-home-chips"));
      $("pp-home-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const q = $("pp-home-input").value.trim();
        if (!q) return;
        $("pp-home-input").value = "";
        $("pp-home-input").blur();
        search(q);
      });
      $("pp-home-refresh").addEventListener("click", () => (home.state ? home.refresh() : loadHome()));
    },
  });

  registerView({
    name: "search",
    nav: { title: "Search", icon: "search", order: 15 },
    html: `
      <div class="ytt-search-row">
        <form id="pp-search-form" class="list-search-bar">
          <span class="list-search-icon">${ICONS.search}</span>
          <input id="pp-search-input" class="list-search-input" type="text" placeholder="Search YouTube..." autocomplete="off" spellcheck="false">
          <button type="button" id="pp-search-clear" class="list-search-clear" title="Clear search" style="display:none">${ICONS.close}</button>
        </form>
        ${yttViewToggleHTML()}
      </div>
      <div id="pp-search-chips" class="pp-fchips hidden"></div>
      <div id="pp-search-head" class="pp-view-head hidden">
        <h3 class="pp-view-title"><span id="pp-results-title" class="pp-view-name"></span></h3>
        <div class="pp-tools">
          <button type="button" id="pp-refresh" class="delete-video-btn popup-refresh" title="Refresh">${ICONS.refresh}</button>
        </div>
      </div>
      <ul id="pp-results" class="popup-list ytt-cardable"></ul>
      <div id="pp-search-idle" class="pp-search-idle">
        ${SEARCH_ART}
        <p class="pp-empty-title">Search YouTube</p>
        <span class="pp-empty-text">Videos, playlists and mixes. Play them here, add them to Up Next or save them to a playlist. Paste a playlist link to save the whole list.</span>
      </div>`,
    onShow() {
      if (!results.state) restoreFeed(SEARCH_KEY, results, null, (saved) => setSearchMode(saved.opts.query));
      if (!results.state && !$("pp-search-input").value) setTimeout(() => isActive("search") && $("pp-search-input").focus(), 0);
    },
    bind() {
      dragScroll($("pp-search-chips"));
      $("pp-search-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const q = $("pp-search-input").value.trim();
        if (q) search(q);
      });
      $("pp-search-input").addEventListener("input", () => {
        $("pp-search-clear").style.display = $("pp-search-input").value ? "flex" : "none";
      });
      $("pp-search-clear").addEventListener("click", clearSearch);
      $("pp-refresh").addEventListener("click", () => results.refresh());
    },
  });

  // ─── Player ───
  // The background decides what plays; while this popup is open it sends the
  // watch page to load into the picture frame here. The frame only loads
  // while the Player view is on screen: a YouTube frame started inside a
  // hidden view never paints its picture.
  //
  // Normally the picture is the background player's own video, streamed here
  // (see player-frame.js): it's there at once. Until it arrives the thumbnail
  // shows; if it doesn't come, the old way takes over: a muted YouTube frame.
  let pendingUrl = null;
  let streaming = false;
  let fallbackTimer = 0;
  let pc = null;
  function loadFrame(url) {
    const frame = $("pp-embed");
    if (streaming || playbackSettings.audioOnly) return;
    if (!isActive("player")) return void (pendingUrl = url);
    pendingUrl = null;
    frame.classList.remove("hidden");
    if (frame.src !== url) frame.src = url;
  }
  function showPoster(id) {
    const img = $("pp-poster");
    img.dataset.id = id || "";
    if (id) img.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
    img.classList.toggle("hidden", !id);
  }
  function waitForStream(url) {
    clearTimeout(fallbackTimer);
    // Always the newest video: if the stream fails later, the fallback frame
    // loads this one (a stale URL here loaded the previous video).
    pendingUrl = url;
    if (streaming) return;
    fallbackTimer = setTimeout(() => !streaming && pendingUrl && loadFrame(pendingUrl), 4000);
  }
  async function onStreamOffer(port, msg) {
    try { pc?.close(); } catch {}
    const conn = (pc = new RTCPeerConnection());
    conn.ontrack = (e) => {
      const video = $("pp-pic");
      video.srcObject = e.streams[0] || new MediaStream([e.track]);
      // Chrome may pause (or not start) a muted video while it's hidden (the
      // popup opens on Home): start it again whenever that happens.
      video.onpause = () => video.srcObject && !document.hidden && video.play().catch(() => {});
      video.play().catch(() => {});
      video.onplaying = () => {
        streaming = true;
        clearTimeout(fallbackTimer);
        video.classList.remove("hidden");
        // The stream replaces the fallback frame if it was loading.
        const frame = $("pp-embed");
        frame.classList.add("hidden");
        if (frame.src && frame.src !== "about:blank") frame.src = "about:blank";
        updateMini();
      };
    };
    conn.onconnectionstatechange = () => {
      if (pc === conn && /failed|closed/.test(conn.connectionState)) onStreamLost();
    };
    await conn.setRemoteDescription({ type: "offer", sdp: msg.sdp });
    await conn.setLocalDescription(await conn.createAnswer());
    if (conn.iceGatheringState !== "complete")
      await new Promise((r) => {
        const t = setTimeout(r, 1500);
        conn.addEventListener("icegatheringstatechange", () => conn.iceGatheringState === "complete" && (clearTimeout(t), r()));
      });
    if (pc === conn) port.postMessage({ type: "stream-answer", sid: msg.sid, sdp: conn.localDescription.sdp });
  }
  function onStreamLost() {
    streaming = false;
    $("pp-pic").classList.add("hidden");
    if (pendingUrl) loadFrame(pendingUrl);
  }
  // The video the picture is for. When it changes, the old stream (its last
  // frame frozen once that player is gone) gives way to the thumbnail until
  // the new video's stream arrives.
  let shownId = null;
  function dropStream() {
    clearTimeout(fallbackTimer);
    try { pc?.close(); } catch {}
    pc = null;
    streaming = false;
    $("pp-pic").srcObject = null;
    $("pp-pic").classList.add("hidden");
    updateMini();
  }
  let playerPort = null;
  function connectPlayer() {
    const port = (playerPort = chrome.runtime.connect({ name: "popup-page" }));
    port.onMessage.addListener((msg) => {
      if (msg.type === "load") {
        // Something new to play: show it. Reopening the popup (sync) just
        // gets it ready for when the Player view is opened.
        if (!msg.sync) showView("player");
        const id = msg.video?.id || null;
        if (shownId && id !== shownId && streaming) {
          dropStream();
          // A floating window keeps its frame (no new connection), so ask.
          port.postMessage({ type: "stream-request" });
        }
        shownId = id;
        showPoster(id);
        waitForStream(msg.url);
      } else if (msg.type === "focus") {
        showView("player");
      } else if (msg.type === "stream-offer") {
        onStreamOffer(port, msg).catch(onStreamLost);
        return;
      } else if (msg.type === "stream-failed") {
        onStreamLost();
        return;
      } else if (msg.type === "stop") {
        pendingUrl = null;
        shownId = null;
        dropStream();
        showPoster(null);
        $("pp-embed").src = "about:blank";
        $("pp-embed").classList.add("hidden");
      }
      refreshPlayer();
    });
    // The background restarts now and then; reconnect so it knows we're here.
    port.onDisconnect.addListener(() => setTimeout(connectPlayer, 500));
  }

  // Audio only was turned off: get the picture (it wasn't loaded meanwhile).
  chrome.storage.onChanged.addListener((changes, area) => {
    const c = area === "local" && changes.ytt_playback_settings;
    if (!c || !c.oldValue?.audioOnly || c.newValue?.audioOnly || streaming || !pendingUrl) return;
    playerPort?.postMessage({ type: "stream-request" });
    waitForStream(pendingUrl);
  });

  // Floating Mode (Alt+F, as on YouTube): Chrome's own picture-in-picture
  // on the background player's video. It floats on top of every window and
  // keeps going after the popup closes. Alt+F again brings it back.
  async function toggleFloating() {
    const r = await send({ action: "PLAYER_PIP" });
    if (r?.success) return r.pip ? undefined : toast("Floating player", "Closed", ICONS.pip);
    if (r?.error === "busy") return;
    if (r?.error === "Play something first") return toast("Floating player", r.error, ICONS.pip);
    toast("Couldn't float the video", r?.error || "Try again", ICONS.close);
  }
  const floatTitle = () => `Floating player: keeps playing on top of every window${keybindSettings.toggleFloating ? ` (${keybindSettings.toggleFloating})` : ""}`;

  // Without a time it starts where it was left (the background knows).
  async function play(v, startAt) {
    await send({ action: "PLAYER_PLAY", video: v, startAt });
    showView("player");
  }

  // The list the player is going through: the playlist it was started from
  // (by name), or Up Next. The current video is marked.
  let lastDuration = 0;
  let lastTime = 0;
  // After a seek from here, show where it's going until the player catches
  // up, instead of jumping back to the old position for a moment.
  let holdTimeUntil = 0;
  function showTime(t) {
    $("pp-cur").textContent = fmtClock(t);
    $("pp-fill").style.width = `${lastDuration ? Math.min(100, (t / lastDuration) * 100) : 0}%`;
    $("pp-progress").setAttribute("aria-valuenow", String(Math.round(t)));
    $("pp-progress").setAttribute("aria-valuetext", fmtClock(t));
  }
  let lastQueueKey = "";
  let noticeAt = Date.now();
  // The slider's filled part and the speaker icon follow the volume.
  let volumeBeforeMute = 1;
  function setVolumeUI(v) {
    const range = $("pp-vol");
    range.value = v;
    range.style.setProperty("--val", `${Math.round(v * 100)}%`);
    $("pp-mute").innerHTML = +v === 0 ? ICONS.volumeOff : ICONS.volume;
    $("pp-mute").title = +v === 0 ? "Unmute" : "Mute";
  }

  // The live picture only shows once the player has really got going;
  // until then (loading, an ad, a new video starting) the thumbnail shows,
  // with a spinner while it's on its way, instead of a black box.
  // Audio only: it stays.
  function updatePicture(s, current) {
    const id = s.videoId || current?.id;
    if (!s.active || !id) return;
    const poster = $("pp-poster");
    if (poster.dataset.id !== id) showPoster(id);
    const pic = $("pp-pic");
    const hasPicture = streaming ? pic.readyState >= 2 && pic.videoWidth > 0 : !$("pp-embed").classList.contains("hidden");
    const ready =
      !playbackSettings.audioOnly && hasPicture && !s.loading && !s.adShowing && s.duration > 0 && s.currentTime > 0.3 && (!current || s.videoId === current.id);
    $("pp-now").querySelector(".popup-embed").classList.toggle("pic-wait", !ready);
    const going = playbackSettings.audioOnly && !s.loading && s.duration > 0;
    $("pp-wait").classList.toggle("hidden", ready || going || (!!s.paused && !s.loading));
  }

  function setAutoplayUI(on) {
    $("pp-autoplay").checked = on;
    $("pp-autoplay-wrap").title = on
      ? "Autoplay is on: a suggested video plays when this one ends"
      : "Autoplay is off";
  }

  async function refreshPlayer() {
    const s = (await send({ action: "PLAYER_STATUS" })) || {};
    const queue = s.queue || [];
    const current = queue[s.index];
    // The Player button in the header shows a dot while playing (popup.css).
    navBtns.player?.classList.toggle("is-playing", !!s.active && !s.paused);
    $("pp-empty").classList.toggle("hidden", !!s.active);
    $("pp-now").classList.toggle("hidden", !s.active);
    if (s.active) {
      $("pp-title").textContent = s.title || current?.title || "Loading...";
      $("pp-channel").textContent = s.channel || current?.channel || "";
      $("pp-toggle").innerHTML = s.paused || s.loading ? ICONS.play : ICONS.pause;
      $("pp-stage").classList.toggle("paused", !!(s.paused || s.loading));
      lastDuration = s.duration || 0;
      $("pp-dur").textContent = fmtClock(s.duration);
      $("pp-progress").setAttribute("aria-valuemax", String(Math.round(lastDuration)));
      if (Date.now() > holdTimeUntil) {
        lastTime = s.currentTime || 0;
        showTime(lastTime);
      }
      if (document.activeElement !== $("pp-vol")) setVolumeUI(s.muted ? 0 : s.volume ?? 1);
    }
    updatePicture(s, current);
    lastStatus = s;
    updateMini();
    $("pp-float").classList.toggle("on", !!s.pip);
    $("pp-jump").classList.toggle("hidden", s.jump == null);
    if (s.jump != null) $("pp-jump").title = `Jump to most replayed (${fmtClock(s.jump)})`;
    // What the player just did by itself, unless it was before this popup opened.
    if (s.notice && s.notice.at > noticeAt) {
      noticeAt = s.notice.at;
      toast("Player", s.notice.text, ICONS.play);
    }
    // Suggested videos (and Autoplay) for a video played on its own, not
    // for a playlist. popup-watch.js fills the list.
    const single = s.source?.type !== "playlist";
    $("pp-related-section").classList.toggle("hidden", !s.active || !single);
    // Outside a playlist, Up Next shows only while something is queued to
    // play after this video (videos already played don't count).
    $("pp-queue-section").classList.toggle("hidden", !queue.length || (single && s.index >= queue.length - 1));
    if (document.activeElement !== $("pp-autoplay")) setAutoplayUI(s.autoplay !== false);

    // popup-watch.js shows the video's YouTube page details under the player.
    document.dispatchEvent(new CustomEvent("pp-player-status", { detail: { ...s, current: s.active ? queue[s.index] || null : null } }));

    const fromPlaylist = s.source?.type === "playlist";
    const liveName = fromPlaylist ? window.pp.playlistName?.(s.source.id) : null;
    const name = fromPlaylist ? liveName || s.source.name || "Playlist" : "Up Next";
    const key = JSON.stringify([name, s.index, !!s.paused, queue.map((v) => v.id)]);
    if (key === lastQueueKey) return; // re-render only when the list changes
    lastQueueKey = key;
    $("pp-queue-title").textContent = name;
    $("pp-count").textContent = queue.length ? `${Math.max(0, s.index) + 1} of ${queue.length}` : "0";
    $("pp-queue-open").classList.toggle("hidden", !liveName);
    $("pp-queue-open").onclick = () => window.pp.openPlaylist?.(s.source.id);
    $("pp-queue").replaceChildren(
      ...(queue.length
        ? queue.map((v, i) => {
            const isCurrent = i === s.index;
            const row = videoRow(
              v,
              isCurrent
                ? []
                : [
                    iconBtn("play", "Play now", () => play(v), "primary"),
                    iconBtn("close", "Remove", async () => { await send({ action: "PLAYER_REMOVE", id: v.id }); refreshPlayer(); }),
                  ],
              () => (isCurrent ? null : play(v)),
            );
            if (isCurrent) {
              row.classList.add("pp-current");
              row.title = "Playing now";
              row.querySelector(".popup-thumb-wrap").append(el("span", "pp-now-badge", s.paused ? "Paused" : "Playing"));
            }
            return row;
          })
        : []),
    );
  }

  // ─── Mini player ───
  // Away from the Player view, what's playing shows in a small window in a
  // corner, as on YouTube. Drag it anywhere (the spot is kept); click the
  // picture to go back to the Player; close it to stop the video. It shows
  // the same stream as the Player view (one stream can feed both), or the
  // thumbnail until the picture is going.
  let lastStatus = {};
  let mini = null;
  // Closed with its X: it stays away (the video plays on) until the Player has
  // been opened again or playback ends.
  let miniClosed = !!popupState.keep("miniClosed", () => miniClosed);
  const MINI_POS_KEY = "ytt_mini_pos";
  const miniPart = (c) => mini.querySelector(`.pp-mini-${c}`);
  // Kept inside what's really on screen: Chrome can show the popup shorter
  // than the page asks for, so the window counts too, not just the sheet.
  function placeMini(pos) {
    const gap = 8;
    const viewW = Math.min(sidebar.clientWidth, window.innerWidth);
    const viewH = Math.min(sidebar.clientHeight, window.innerHeight, document.documentElement.clientHeight);
    const maxX = viewW - mini.offsetWidth - gap;
    const maxY = viewH - mini.offsetHeight - gap;
    const x = Math.round(Math.min(Math.max(gap, pos?.x ?? maxX - 4), maxX));
    const y = Math.round(Math.min(Math.max(gap, pos?.y ?? maxY - 4), maxY));
    mini.style.left = `${x}px`;
    mini.style.top = `${y}px`;
    return { x, y };
  }
  const savedMiniPos = () => {
    try { return JSON.parse(localStorage.getItem(MINI_POS_KEY)) || null; } catch { return null; }
  };
  function buildMini() {
    mini = el("div", "pp-mini hidden");
    mini.innerHTML = `
      <div class="pp-mini-pic">
        <img class="pp-mini-poster" alt="">
        <video class="pp-mini-video" muted playsinline disablepictureinpicture></video>
        <div class="pp-mini-ov">
          <button class="ov-btn sm pp-mini-expand" title="Open the Player">${ICONS.expand}</button>
          <button class="ov-btn sm pp-mini-close" title="Hide: the video keeps playing">${ICONS.close}</button>
          <div class="pp-mini-mid">
            <button class="ov-btn sm pp-mini-prev" title="Previous">${ICONS.skipBack}</button>
            <button class="ov-btn main pp-mini-toggle" title="Play / Pause">${ICONS.play}</button>
            <button class="ov-btn sm pp-mini-next" title="Next">${ICONS.skipFwd}</button>
          </div>
        </div>
        <div class="pp-mini-bar"><div class="pp-mini-fill"></div></div>
      </div>
      <div class="pp-mini-meta"><span class="pp-mini-title"></span><span class="pp-mini-channel"></span></div>`;
    sidebar.append(mini);
    const video = miniPart("video");
    // Chrome may pause a muted video it thinks nobody sees: keep it going.
    video.onpause = () => video.srcObject && !document.hidden && video.play().catch(() => {});
    const after = (p) => p.then(() => setTimeout(refreshPlayer, 150));
    miniPart("expand").addEventListener("click", () => showView("player"));
    miniPart("close").addEventListener("click", () => {
      miniClosed = true;
      updateMini();
    });
    miniPart("toggle").addEventListener("click", () => after(send({ action: "PLAYER_CMD", cmd: "toggle" })));
    miniPart("prev").addEventListener("click", () => after(send({ action: "PLAYER_PREV" })));
    miniPart("next").addEventListener("click", () => after(send({ action: "PLAYER_NEXT" })));

    // Drag from anywhere but a button. A press that doesn't move is a click:
    // on the picture or the title, it opens the Player. The moves are
    // followed on the whole window (and captured when Chrome allows), so a
    // fast drag that leaves the box still carries it along.
    let drag = null;
    mini.addEventListener("dragstart", (e) => e.preventDefault());
    mini.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      e.preventDefault();
      try { mini.setPointerCapture(e.pointerId); } catch {}
      drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: mini.offsetLeft, y: mini.offsetTop, moved: false };
    });
    window.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.sx;
      const dy = e.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      mini.classList.add("dragging");
      placeMini({ x: drag.x + dx, y: drag.y + dy });
    });
    const endDrag = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { moved } = drag;
      drag = null;
      mini.classList.remove("dragging");
      if (moved) localStorage.setItem(MINI_POS_KEY, JSON.stringify({ x: mini.offsetLeft, y: mini.offsetTop }));
      else if (e.type === "pointerup") showView("player");
    };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    // Back inside the edges whenever its size or the window's changes.
    const keepInside = () => mini.classList.contains("hidden") || drag || placeMini({ x: mini.offsetLeft, y: mini.offsetTop });
    window.addEventListener("resize", keepInside);
    new ResizeObserver(keepInside).observe(mini);
  }
  // Where the video is on screen before a switch: the mini player, or the
  // Player view's. After it, the other one grows or shrinks from there.
  const onScreen = (e) => !!e && e.getClientRects().length > 0;
  function videoBoxes() {
    const pic = mini && !mini.classList.contains("hidden") && !mini.dataset.leaving ? miniPart("pic") : null;
    const stage = inExtra() && isActive("player") && !$("pp-now")?.classList.contains("hidden") ? $("pp-stage") : null;
    return { mini: onScreen(pic) ? pic.getBoundingClientRect() : null, stage: onScreen(stage) ? stage.getBoundingClientRect() : null };
  }
  function playMorph(m) {
    if (!m || calm() || !motionReady) return;
    const stage = $("pp-stage");
    if (m.mini && inExtra() && isActive("player") && onScreen(stage)) {
      // Mini player → Player: the video grows out of it; the view just fades.
      skipSlide = flipFrom(stage, m.mini);
    } else if (m.stage && mini && !mini.classList.contains("hidden")) {
      // Player → elsewhere: the mini player shrinks out of the big video.
      const pic = miniPart("pic").getBoundingClientRect();
      const box = mini.getBoundingClientRect();
      const k = m.stage.width / pic.width;
      const from = { left: m.stage.left - (pic.left - box.left) * k, top: m.stage.top - (pic.top - box.top) * k, width: box.width * k, height: box.height * k };
      if (flipFrom(mini, from)) miniPart("meta").animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: MOTION_MS, easing: "ease-out" });
    }
  }
  function updateMini() {
    if (!sidebar) return;
    const s = lastStatus;
    const inPlayer = inExtra() && isActive("player");
    if (inPlayer || s.active === false) miniClosed = false;
    const show = !!s.active && !inPlayer && !miniClosed;
    if (!show) {
      if (mini && !mini.classList.contains("hidden") && !mini.dataset.leaving) {
        const done = () => {
          delete mini.dataset.leaving;
          mini.classList.add("hidden");
          miniPart("video").srcObject = null;
        };
        // Stopped or closed: it fades away. Opening the Player: it goes at once (the
        // Player's video grows out of it).
        if ((!s.active || miniClosed) && !calm()) {
          mini.dataset.leaving = "1";
          mini.getAnimations().forEach((a) => a.cancel());
          mini
            .animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.92)" }], { duration: 200, easing: "cubic-bezier(0.3, 0, 1, 1)" })
            .finished.then(done, () => {});
        } else done();
      }
      return;
    }
    if (!mini) buildMini();
    if (mini.dataset.leaving) {
      mini.getAnimations().forEach((a) => a.cancel());
      delete mini.dataset.leaving;
    }
    const appearing = mini.classList.contains("hidden");
    mini.classList.remove("hidden");
    const current = (s.queue || [])[s.index];
    const id = s.videoId || current?.id;
    const poster = miniPart("poster");
    if (id && poster.dataset.id !== id) {
      poster.dataset.id = id;
      poster.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
    }
    const video = miniPart("video");
    const stream = streaming && !playbackSettings.audioOnly ? $("pp-pic")?.srcObject || null : null;
    if (video.srcObject !== stream) {
      video.srcObject = stream;
      if (stream) video.play().catch(() => {});
    }
    // As in the Player view: the thumbnail until the picture has really started.
    const ready = !!stream && !s.loading && !s.adShowing && s.duration > 0 && s.currentTime > 0.3 && (!current || s.videoId === current.id);
    video.classList.toggle("off", !ready);
    const paused = !!(s.paused || s.loading);
    mini.classList.toggle("paused", paused);
    miniPart("toggle").innerHTML = paused ? ICONS.play : ICONS.pause;
    miniPart("toggle").title = paused ? "Play" : "Pause";
    miniPart("title").textContent = s.title || current?.title || "Loading...";
    miniPart("channel").textContent = s.channel || current?.channel || "";
    miniPart("fill").style.width = `${s.duration ? Math.min(100, ((s.currentTime || 0) / s.duration) * 100) : 0}%`;
    // Placed once it's filled in: placed empty, it grew past the bottom edge.
    if (appearing) {
      placeMini(savedMiniPos());
      if (!calm() && motionReady)
        mini.animate([{ opacity: 0, transform: "translateY(12px) scale(0.96)" }, { opacity: 1, transform: "none" }], { duration: MOTION_MS, easing: MOTION_EASE });
    }
  }

  registerView({
    name: "player",
    nav: { title: "Player", icon: "player", order: 40 },
    html: `
      <ul id="pp-empty" class="popup-list"></ul>
      <div id="pp-now" class="popup-now hidden">
        <!-- The video with YouTube-style controls over it: they show on
             hover and while paused, and fade out while it plays. -->
        <div class="popup-embed" id="pp-stage">
          <img id="pp-poster" alt="">
          <iframe id="pp-embed" class="hidden" inert tabindex="-1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen"></iframe>
          <video id="pp-pic" class="hidden" muted playsinline disablepictureinpicture></video>
          <div id="pp-wait" class="pp-wait hidden"><div class="loading-spinner"></div></div>
          <div class="pp-ov">
            <div class="pp-ov-top">
              <label class="pp-autoplay" id="pp-autoplay-wrap" title="Autoplay is on: a suggested video plays when this one ends">
                <input type="checkbox" id="pp-autoplay" aria-label="Autoplay">
                <span class="pp-ap-track"><span class="pp-ap-knob">${ICONS.play}</span></span>
              </label>
              <button class="ov-btn sm" id="pp-show" title="Open on YouTube">${ICONS.external}</button>
              <button class="ov-btn sm pp-stop" id="pp-stop" title="Clear the player: stop the video and empty its list">${ICONS.close}</button>
            </div>
            <div class="popup-controls">
              <button class="ov-btn" id="pp-prev" title="Previous">${ICONS.skipBack}</button>
              <button class="ov-btn" id="pp-back" title="Back 10s">${ICONS.rewind}</button>
              <button class="ov-btn main" id="pp-toggle" title="Play / Pause (Ctrl+Shift+9)">${ICONS.play}</button>
              <button class="ov-btn" id="pp-fwd" title="Forward 10s">${ICONS.forward}</button>
              <button class="ov-btn" id="pp-next" title="Next">${ICONS.skipFwd}</button>
            </div>
            <div class="pp-ov-bottom">
              <span class="pp-times"><span id="pp-cur" class="time-readout">0:00</span><span class="pp-times-sep">/</span><span id="pp-dur" class="time-readout">0:00</span></span>
              <span class="pp-spacer"></span>
              <button class="ov-btn sm hidden" id="pp-jump" title="Jump to most replayed">${ICONS.jump}</button>
              <div class="pp-volume">
                <button class="ov-btn sm" id="pp-mute" title="Mute">${ICONS.volume}</button>
                <input id="pp-vol" class="pp-range" type="range" min="0" max="1" step="0.05" aria-label="Volume">
              </div>
              <button class="ov-btn sm" id="pp-float" title="Floating player">${ICONS.pip}</button>
            </div>
          </div>
          <div id="pp-progress" class="pp-seek" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuenow="0"><div id="pp-fill" class="pp-seek-fill" style="width:0%"></div></div>
        </div>
        <div class="popup-now-meta">
          <span id="pp-title" class="video-title"></span>
          <span id="pp-channel" class="video-channel"></span>
        </div>
      </div>
      <div id="pp-info" class="pp-info hidden"></div>
      <div id="pp-tabs" class="pp-tabs hidden"></div>
      <div id="pp-queue-section">
        <div class="pp-view-head">
          <h3 class="pp-view-title"><span id="pp-queue-title" class="pp-view-name">Up Next</span><span id="pp-count" class="header-period-tag">0</span></h3>
          <div class="pp-tools">
            <button class="header-pill-btn muted pp-open-pl hidden" id="pp-queue-open" title="Open this playlist">${ICONS.playlists}<span>Open</span></button>
          </div>
        </div>
        <ul id="pp-queue" class="popup-list"></ul>
      </div>
      <div id="pp-related-section" class="hidden">
        <div class="pp-view-head">
          <h3 class="pp-view-title"><span class="pp-view-name">Suggested</span></h3>
          <div class="pp-tools">${yttViewToggleHTML()}</div>
        </div>
        <ul id="pp-related" class="popup-list ytt-cardable"></ul>
      </div>
      <div id="pp-comments" class="pp-comments tab-off"></div>`,
    onShow() {
      if (pendingUrl && !streaming) waitForStream(pendingUrl);
      const pic = $("pp-pic");
      if (pic.srcObject && pic.paused) pic.play().catch(() => {});
      if (!$("pp-empty").childElementCount) {
        $("pp-empty").append(
          emptyState({
            icon: "player",
            title: "Nothing playing",
            text: "Pick a video from Home, Search, a channel, a playlist or your history. It keeps playing when you close this popup.",
            actions: [
              { label: "Home", primary: true, onClick: () => showView("home") },
              { label: "Playlists", onClick: () => showView("playlists") },
            ],
          }),
        );
      }
      lastQueueKey = "";
      refreshPlayer();
    },
    bind() {
      const cmd = (c) => send({ action: "PLAYER_CMD", ...c }).then(() => setTimeout(refreshPlayer, 150));
      $("pp-toggle").addEventListener("click", () => cmd({ cmd: "toggle" }));
      $("pp-back").addEventListener("click", () => cmd({ cmd: "skip", seconds: -10 }));
      $("pp-fwd").addEventListener("click", () => cmd({ cmd: "skip", seconds: 10 }));
      $("pp-jump").addEventListener("click", () => cmd({ cmd: "jump" }));
      $("pp-next").addEventListener("click", () => send({ action: "PLAYER_NEXT" }).then(refreshPlayer));
      $("pp-prev").addEventListener("click", () => send({ action: "PLAYER_PREV" }).then(refreshPlayer));
      const seekTo = (t) => {
        if (!lastDuration) return;
        lastTime = Math.min(lastDuration, Math.max(0, t));
        holdTimeUntil = Date.now() + 1500;
        showTime(lastTime);
        cmd({ cmd: "seek", time: lastTime });
      };
      // Click or drag on the bar; the knob follows while dragging and the
      // player seeks on release.
      // The controls over the video: shown while the pointer moves over it,
      // hidden 2.5s after it stops (they stay up while paused, see CSS).
      const stage = $("pp-stage");
      let idleTimer = 0;
      // Not while the pointer rests on a control (the seek bar, a button):
      // as on YouTube, they stay up then.
      const onControl = () => !!stage.querySelector(".pp-seek:hover, .ov-btn:hover, .pp-volume:hover, .pp-autoplay:hover, .pp-seek.dragging");
      const wake = () => {
        stage.classList.add("awake");
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => (onControl() ? wake() : stage.classList.remove("awake")), 2500);
      };
      stage.addEventListener("pointermove", wake);
      stage.addEventListener("pointerdown", wake);
      stage.addEventListener("pointerleave", () => { clearTimeout(idleTimer); stage.classList.remove("awake"); });
      stage.addEventListener("focusin", wake);
      // A click on the picture itself plays / pauses, as on YouTube.
      stage.addEventListener("click", (e) => {
        if (e.target.closest("button, input, label, .pp-seek")) return;
        $("pp-toggle").click();
      });
      const bar = $("pp-progress");
      const timeAt = (e) => {
        const r = bar.getBoundingClientRect();
        return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * lastDuration;
      };
      bar.addEventListener("pointerdown", (e) => {
        if (!lastDuration || e.button !== 0) return;
        e.preventDefault();
        bar.focus();
        bar.setPointerCapture(e.pointerId);
        bar.classList.add("dragging");
        holdTimeUntil = Infinity;
        showTime(timeAt(e));
      });
      bar.addEventListener("pointermove", (e) => {
        if (bar.classList.contains("dragging")) showTime(timeAt(e));
      });
      const endDrag = (e) => {
        if (!bar.classList.contains("dragging")) return;
        bar.classList.remove("dragging");
        seekTo(timeAt(e));
      };
      bar.addEventListener("pointerup", endDrag);
      bar.addEventListener("pointercancel", endDrag);
      const setVolume = (v) => {
        setVolumeUI(v);
        send({ action: "PLAYER_CMD", cmd: "volume", volume: v });
      };
      $("pp-vol").addEventListener("input", () => setVolume(+$("pp-vol").value));
      $("pp-mute").addEventListener("click", () => {
        const v = +$("pp-vol").value;
        if (v > 0) volumeBeforeMute = v;
        setVolume(v > 0 ? 0 : volumeBeforeMute || 1);
      });
      window.addEventListener("blur", () =>
        setTimeout(() => {
          if (document.activeElement === $("pp-embed") && document.hasFocus?.() !== false) {
            $("pp-embed").blur();
            $("pp-progress").focus({ preventScroll: true });
          }
        }),
      );
      // Arrow keys on the Player view, as on YouTube: ←/→ seek 5s, ↑/↓ volume 5%.
      document.addEventListener("keydown", (e) => {
        if (!isActive("player") || $("pp-now").classList.contains("hidden")) return;
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const t = e.target;
        if (t.isContentEditable || (t.matches?.("input, textarea, select") && t.id !== "pp-vol")) return;
        if (document.querySelector(".pp-nav-menu.open, .stats-modal-overlay")) return;
        const seek = { ArrowLeft: -5, ArrowRight: 5 }[e.key];
        const vol = { ArrowUp: 0.05, ArrowDown: -0.05 }[e.key];
        if (seek === undefined && vol === undefined) return;
        e.preventDefault(); // no page scroll, no native slider step
        if (seek !== undefined) seekTo(lastTime + seek);
        else setVolume(Math.round(Math.min(1, Math.max(0, +$("pp-vol").value + vol)) * 100) / 100);
      });
      $("pp-autoplay").addEventListener("change", (e) => {
        const on = e.target.checked;
        setAutoplayUI(on);
        send({ action: "PLAYER_AUTOPLAY", on });
        toast("Autoplay", on ? "On: a suggested video plays when this one ends" : "Off", ICONS.play);
      });
      $("pp-show").addEventListener("click", () => send({ action: "PLAYER_SHOW" }));
      $("pp-float").addEventListener("click", toggleFloating);
      $("pp-float").addEventListener("mouseenter", () => ($("pp-float").title = floatTitle()));
      $("pp-stop").addEventListener("click", () => send({ action: "PLAYER_STOP" }).then(refreshPlayer));
      setInterval(() => {
        if (isActive("player") || navBtns.player.classList.contains("is-playing") || lastStatus.active) refreshPlayer();
      }, 1000);
      connectPlayer();
      refreshPlayer();
    },
  });

  // History rows in the sheet: play from where you left off.
  window.yttOpenVideo = (id, time) => {
    const entry = Object.values(allHistory || {})
      .flatMap((d) => d.videos || [])
      .find((v) => v.id === id);
    play({ id, title: entry?.title || "", channel: entry?.channelName || "" }, time);
  };

  // Shared with popup-playlists.js and popup-subs.js. They add their own
  // hooks here too (playlistName, openPlaylist, importPlaylist).
  window.pp = {
    ICONS, send, el, $, toast, iconBtn, messageRow, emptyState, videoRow, play, enqueue, openYtList, playYtList,
    registerView, showView, isActive, makeFeed, dragScroll, playlistCard, saver, restoreFeed,
    get pane() { return pane; },
    refreshPlayer() { lastQueueKey = ""; return refreshPlayer(); },
  };

  // Mount once every popup script has registered its views.
  const start = () => {
    if (window.yttPopupSidebar) mount(window.yttPopupSidebar);
    else document.addEventListener("ytt-popup-ready", (e) => mount(e.detail), { once: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
