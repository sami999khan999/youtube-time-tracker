// === Playback: settings and decisions ===
// Shared by the YouTube pages, the popup and the background: what the
// playback settings are, and the choices made from them. No DOM and no
// Chrome APIs here, so tests/test_playback.js can run it.
// (Loaded twice on a YouTube page, in playback.js and in content.js: it only
// sets one property, so that's harmless.)

(() => {
  const DEFAULTS = {
    resume: true,        // start a video where it was left
    sponsors: true,      // skip promotions inside videos (SponsorBlock)
    autoPip: true,       // float the video when its tab is left
    audioOnly: false,    // lowest quality, thumbnail instead of the picture
    quality: "auto",     // "auto" leaves it to YouTube
    speed: 1,
    channelSpeed: false, // remember a speed per channel
    channels: {},        // channel id -> { name, rate }
  };

  const QUALITIES = { hd2160: "2160p", hd1440: "1440p", hd1080: "1080p", hd720: "720p", large: "480p", medium: "360p", small: "240p", tiny: "144p" };
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

  // Where to start a video again, in seconds. 0: from the beginning (barely
  // started, or watched to about the end). Songs start over, long mixes don't.
  function resumeAt(position, duration, music = false) {
    if (!(position >= 10) || !(duration > 0)) return 0;
    if (music && duration < 15 * 60) return 0;
    const ending = Math.min(120, Math.max(10, duration * 0.05));
    return duration - position <= ending ? 0 : Math.floor(position);
  }

  // The same, from the watch history: the last place this video was left.
  function resumeFromHistory(history, id) {
    for (const day of Object.keys(history || {}).sort().reverse()) {
      const v = (history[day]?.videos || []).find((x) => x.id === id);
      if (v?.currentPosition > 0) return resumeAt(v.currentPosition, v.totalDuration, v.music);
    }
    return 0;
  }

  // The replay graph's peaks. Its start is always high (everyone starts
  // there), so the first few percent don't count.
  function peaks(markers) {
    const m = markers || [];
    const out = [];
    for (let i = Math.max(2, Math.ceil(m.length * 0.04)); i < m.length; i++) {
      const score = m[i].score;
      if (score < 0.25 || score < (m[i - 1]?.score ?? 0) || score <= (m[i + 1]?.score ?? 0)) continue;
      out.push({ time: m[i].start, score });
    }
    return out;
  }
  // The most replayed moment still ahead of `now`, or null.
  function jumpTarget(markers, now) {
    const ahead = peaks(markers).filter((p) => p.time > now + 5);
    return ahead.length ? ahead.reduce((a, b) => (b.score > a.score ? b : a)).time : null;
  }

  // The best available quality that isn't above the wanted one; when they're
  // all above it, the lowest. null: leave it alone.
  function pickQuality(wanted, available) {
    const order = Object.keys(QUALITIES);
    const at = order.indexOf(wanted);
    if (at < 0) return null;
    const have = order.filter((q) => (available || []).includes(q));
    return have.find((q) => order.indexOf(q) >= at) || have.at(-1) || null;
  }

  // The speed for a video. A channel's own speed wins; otherwise music and
  // live streams play as they are.
  function speedFor(settings, { channelId, music, live } = {}) {
    if (live) return 1;
    const own = settings.channelSpeed && settings.channels?.[channelId]?.rate;
    return own || (music ? 1 : settings.speed || 1);
  }

  const core = { DEFAULTS, QUALITIES, SPEEDS, resumeAt, resumeFromHistory, peaks, jumpTarget, pickQuality, speedFor };
  if (typeof module !== "undefined") module.exports = core;
  else self.yttPlaybackCore = core;
})();

// === Playback: what happens to a video while it plays ===
// Runs on YouTube's pages and in the extension's background player (not in
// the popup's silent picture frame):
//  - starts a video where it was left (the background player is told where
//    to start by player-bg.js)
//  - skips promotions inside videos
//  - applies the chosen quality and speed, and remembers a channel's speed
//  - audio only: lowest quality, and the thumbnail over the picture
//  - knows the most replayed moment, to jump to it
//  - floats the video when its tab or window is left
// YouTube's player object lives in the page's own JavaScript; player-main.js
// (remote-player/) answers for it there.

(() => {
  if (window.yttPlayback) return;
  const core = self.yttPlaybackCore;
  const inPlayer = window.top !== window;
  if (inPlayer) {
    const ours = location.ancestorOrigins?.[0] === `chrome-extension://${chrome.runtime.id}`;
    if (!ours || new URLSearchParams(location.search).get("ytt_frame") !== "bg") return;
  }

  let settings = { ...core.DEFAULTS };
  let cur = null; // the playing video: { id, channelId, channel, music, live, segments, skipped, rate }

  const getVideo = () => document.querySelector("#movie_player video.html5-main-video");
  const adShowing = () => !!document.querySelector("#movie_player.ad-showing");
  const clock = (s) => {
    s = Math.floor(s);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`;
  };
  const send = async (msg) => {
    try {
      return (await chrome.runtime.sendMessage(msg)) || {};
    } catch {
      return {}; // the extension was reloaded under this page
    }
  };

  // ─── The page's player ───
  let callId = 0;
  const waiting = new Map();
  const heat = new Map(); // videoId -> replay graph
  window.addEventListener("message", (e) => {
    if (e.source !== window) return;
    const reply = e.data?.yttPlayerReply;
    if (reply && waiting.has(reply.id)) {
      waiting.get(reply.id)(reply.error ? null : reply.result);
      waiting.delete(reply.id);
    }
    const h = e.data?.yttHeat;
    if (h?.id && Array.isArray(h.markers)) {
      if (heat.size > 20) heat.delete(heat.keys().next().value);
      heat.set(h.id, h.markers);
      paintJump();
    }
  });
  const call = (method, ...args) =>
    new Promise((resolve) => {
      const id = `pb${++callId}`; // player-frame.js counts its own calls
      waiting.set(id, resolve);
      window.postMessage({ yttPlayerCall: { id, method, args } }, location.origin);
      setTimeout(() => waiting.delete(id) && resolve(null), 1000);
    });

  // ─── Quality ───
  // YouTube keeps a chosen quality for every later video, for a year. That's
  // what a default quality wants: the next videos start with it, with nothing
  // to change. Audio only's 144p must not stay behind, so there what YouTube
  // remembered is put back.
  const QUALITY_KEY = "yt-player-quality"; // YouTube's: { data: '{"quality":1080,...}' }
  const OURS_KEY = "ytt_quality_set";      // it's remembering our default
  function remembered() {
    try {
      const n = JSON.parse(JSON.parse(localStorage.getItem(QUALITY_KEY)).data).quality;
      return Object.keys(core.QUALITIES).find((q) => core.QUALITIES[q] === `${n}p`) || "auto";
    } catch {
      return "auto";
    }
  }
  const setQuality = (q) => call("setPlaybackQualityRange", q, q);
  async function passingQuality(q) {
    const before = localStorage.getItem(QUALITY_KEY);
    await setQuality(q);
    if (before === null) localStorage.removeItem(QUALITY_KEY);
    else localStorage.setItem(QUALITY_KEY, before);
  }
  let lowered = false; // this page plays at audio only's quality
  async function applyQuality() {
    const wanted = settings.quality;
    if (settings.audioOnly) {
      lowered = true;
      const q = core.pickQuality("tiny", await call("getAvailableQualityLevels"));
      if (q) await passingQuality(q);
    } else if (wanted !== "auto") {
      if (lowered || remembered() !== wanted) {
        const q = core.pickQuality(wanted, await call("getAvailableQualityLevels"));
        if (q) await setQuality(q);
        localStorage.setItem(OURS_KEY, "1");
      }
      lowered = false;
    } else if (localStorage.getItem(OURS_KEY)) {
      localStorage.removeItem(OURS_KEY);
      lowered = false;
      await setQuality("auto");
    } else if (lowered) {
      lowered = false;
      await passingQuality(remembered()); // your own choice on YouTube, if any
    }
  }

  // ─── Speed ───
  let rateSet = false; // a speed other than normal was applied: undo it on the next video
  async function applySpeed() {
    if (!cur) return;
    cur.rate = core.speedFor(settings, cur);
    if (cur.rate === 1 && !rateSet && !settings.channelSpeed) return;
    rateSet = cur.rate !== 1;
    await call("setPlaybackRate", cur.rate);
  }
  // A speed you choose is kept for the channel, once it has stayed a moment
  // (holding the mouse on the video plays at 2× only until you let go).
  let rateTimer = 0;
  document.addEventListener("ratechange", (e) => {
    if (e.target !== getVideo() || !settings.channelSpeed) return;
    clearTimeout(rateTimer);
    const video = cur;
    rateTimer = setTimeout(async () => {
      const rate = getVideo()?.playbackRate;
      if (!video?.channelId || video !== cur || video.live || adShowing() || !rate || rate === video.rate) return;
      video.rate = rate;
      rateSet = rate !== 1;
      // Read again first: another tab may have just saved one too.
      const { ytt_playback_settings: saved } = await chrome.storage.local.get("ytt_playback_settings");
      const channels = { ...saved?.channels };
      if (rate === (video.music ? 1 : settings.speed)) delete channels[video.channelId];
      else channels[video.channelId] = { name: video.channel, rate };
      await chrome.storage.local.set({ ytt_playback_settings: { ...settings, ...saved, channels } });
      notice(`${rate === 1 ? "Normal speed" : `${rate}×`} for ${video.channel || "this channel"}`);
    }, 3000);
  }, true);

  // ─── Notices over the video, with a button to undo ───
  let noticeTimer = 0;
  let last = null; // for the popup, which shows the background player's
  function notice(text, action, onAction) {
    last = { at: Date.now(), text };
    const player = document.getElementById("movie_player");
    if (inPlayer || !player) return;
    document.getElementById("ytt-notice")?.remove();
    const box = document.createElement("div");
    box.id = "ytt-notice";
    box.setAttribute("role", "status");
    box.append(Object.assign(document.createElement("span"), { textContent: text }));
    if (action) {
      const b = Object.assign(document.createElement("button"), { type: "button", textContent: action });
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        box.remove();
        onAction();
      });
      box.append(b);
    }
    player.append(box);
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => box.remove(), action ? 7000 : 3000);
  }

  // ─── A new video ───
  // A link to a moment (&t=90s) starts there, not where it was left.
  const linkHasTime = () => ["t", "start", "time_continue"].some((k) => new URLSearchParams(location.search).has(k));
  // Asked for at once (the tracker is about to report a new position), done
  // once the quality is set: changing it loads the video again, and a seek
  // made meanwhile is lost. Through the player, for the same reason.
  async function resume(video, qualityDone) {
    if (inPlayer || !settings.resume || video.live || linkHasTime()) return;
    const { time } = await send({ action: "PLAYBACK_RESUME", id: video.id });
    if (!time) return;
    await qualityDone;
    const v = getVideo();
    if (v && v.readyState < 1) await new Promise((r) => v.addEventListener("loadedmetadata", r, { once: true }));
    if (video !== cur || !v || adShowing()) return;
    // YouTube resumed it by itself (signed in): that may be from another device.
    if (v.currentTime > 8 || !core.resumeAt(time, v.duration, video.music)) return;
    call("seekTo", time, true);
    notice(`Resumed at ${clock(time)}`, "Start over", () => (v.currentTime = 0));
  }
  async function loadSegments(video) {
    if (!settings.sponsors || video.live || video.segments) return;
    video.segments = [];
    const { segments } = await send({ action: "PLAYBACK_SPONSORS", id: video.id });
    if (segments) video.segments = segments;
    else video.segments = null; // it failed: tried again when asked again
  }
  // Opening the same video again after moving around the site counts as new.
  let moved = false;
  window.addEventListener("yt-navigate-start", () => (moved = true));
  let checking = false;
  async function check() {
    if (checking || adShowing() || !getVideo()) return;
    checking = true;
    await ready;
    const info = await call("ytt:info");
    checking = false;
    if (!info?.id || (info.id === cur?.id && !moved)) return;
    moved = false;
    cur = { ...info, segments: null, skipped: new Set(), rate: 1 };
    document.getElementById("ytt-notice")?.remove();
    resume(cur, applyQuality());
    loadSegments(cur);
    applySpeed();
    paintAudioOnly();
    paintJump();
    // Changed video without a page load (the floating background player):
    // its replay graph isn't on this page.
    const id = cur.id;
    if (inPlayer)
      setTimeout(async () => {
        if (cur?.id !== id || heat.has(id)) return;
        heat.set(id, []);
        const { markers } = await send({ action: "PLAYBACK_HEAT", id });
        if (markers) heat.set(id, markers);
      }, 5000);
  }
  for (const type of ["loadeddata", "playing"])
    document.addEventListener(type, (e) => e.target === getVideo() && check(), true);

  // ─── Promotions ───
  // Each is skipped once: going back into it plays it.
  document.addEventListener("timeupdate", (e) => {
    const v = e.target;
    if (!cur || v !== getVideo()) return;
    paintJump();
    if (!settings.sponsors || !cur.segments?.length || v.paused || adShowing()) return;
    const t = v.currentTime;
    const seg = cur.segments.find((s) => t >= s[0] && t < s[1] - 0.5 && !cur.skipped.has(s));
    if (!seg) return;
    cur.skipped.add(seg);
    v.currentTime = Math.min(seg[1], v.duration || seg[1]);
    notice("Skipped a promotion", "Undo", () => (v.currentTime = seg[0]));
  }, true);
  // Played again from the start: skip them again.
  document.addEventListener("ended", (e) => e.target === getVideo() && cur?.skipped.clear(), true);

  // ─── Most replayed ───
  const jumpAt = () => {
    const v = getVideo();
    return cur && v ? core.jumpTarget(heat.get(cur.id), v.currentTime) : null;
  };
  function jump() {
    const t = jumpAt();
    if (t === null) return;
    const v = getVideo();
    const from = v.currentTime;
    v.currentTime = t;
    notice(`Most replayed · ${clock(t)}`, "Back", () => (v.currentTime = from));
  }
  const JUMP_ICON =
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17c3 0 3.5-9 7-9s3.5 9 7 9"/><path d="M15 4h6v6"/><path d="m21 4-6 6"/></svg>';
  function paintJump() {
    if (inPlayer) return;
    let b = document.getElementById("ytt-jump-btn");
    const t = jumpAt();
    if (t === null) return void (b && (b.hidden = true));
    if (!b?.isConnected) {
      const controls = document.querySelector("#movie_player .ytp-right-controls");
      if (!controls) return;
      b = document.createElement("button");
      b.id = "ytt-jump-btn";
      b.className = "ytp-button";
      b.innerHTML = JUMP_ICON;
      const label = () => `Jump to most replayed (${clock(jumpAt() ?? 0)})`;
      b.setAttribute("aria-label", "Jump to most replayed");
      b.addEventListener("mouseenter", () => typeof showPlayerTooltip === "function" && showPlayerTooltip(b, label()));
      b.addEventListener("mouseleave", () => typeof hidePlayerTooltip === "function" && hidePlayerTooltip());
      b.addEventListener("click", (e) => {
        e.preventDefault();
        if (typeof hidePlayerTooltip === "function") hidePlayerTooltip();
        jump();
      });
      controls.prepend(b);
    }
    b.hidden = false;
  }

  // ─── Audio only ───
  // The thumbnail over the picture. Clicks go through it to the player.
  function paintAudioOnly() {
    if (inPlayer) return;
    const player = document.getElementById("movie_player");
    let box = document.getElementById("ytt-audio-only");
    if (!settings.audioOnly || !cur || !player) return void box?.remove();
    if (!box) {
      box = document.createElement("div");
      box.id = "ytt-audio-only";
      const img = document.createElement("img");
      img.alt = "";
      const b = Object.assign(document.createElement("button"), { type: "button", textContent: "Show video" });
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        save({ audioOnly: false });
      });
      box.append(img, b);
      player.append(box);
    }
    const img = box.querySelector("img");
    // Not every video has the large one.
    img.onerror = () => {
      img.onerror = null;
      img.src = `https://i.ytimg.com/vi/${cur.id}/hqdefault.jpg`;
    };
    const src = `https://i.ytimg.com/vi/${cur.id}/maxresdefault.jpg`;
    if (img.dataset.id !== cur.id) {
      img.dataset.id = cur.id;
      img.src = src;
    }
  }

  // ─── Floating when the tab is left ───
  // Chrome calls this when the tab of a playing video is switched away from,
  // and closes the floating video on return. (It asks once whether YouTube
  // may, and only does it on sites you often play videos on.) Newer versions
  // float a video with no handler too, so "off" is a handler that doesn't.
  function setAutoPip() {
    if (inPlayer) return;
    const float = () => settings.autoPip && !settings.audioOnly && getVideo()?.requestPictureInPicture().catch(() => {});
    try {
      navigator.mediaSession.setActionHandler("enterpictureinpicture", float);
    } catch {} // an older Chrome
  }
  document.addEventListener("playing", (e) => e.target === getVideo() && setTimeout(setAutoPip, 500), true);

  // Leaving the window is ours to notice: Chrome only does it for tabs. Two
  // signs, as either can be missing: the background (playback-bg.js) sees the
  // focus leave Chrome, and here the page sees it's no longer drawn. Hyprland
  // stops drawing a window on another workspace yet leaves it "visible";
  // Windows hides a minimized or covered one.
  let floated = null; // why the video floated ("focus" or "unseen"), to undo it on return
  let unseen = false; // not drawn since it floated
  const playing = (v) => v && !v.paused && !v.ended && v.readyState > 0;
  if (!inPlayer) {
    document.addEventListener("leavepictureinpicture", () => ((floated = null), (unseen = false)), true);
    const close = () => {
      floated = null;
      unseen = false;
      if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    };
    chrome.runtime.onMessage.addListener((msg, sender, reply) => {
      const v = getVideo();
      if (msg.action === "WINDOW_LEFT") {
        const float = settings.autoPip && !settings.audioOnly && playing(v) && !document.pictureInPictureElement;
        if (!float) return void reply({ result: "no" });
        floated = msg.why || "focus";
        // Allowed just after a click on the page; otherwise the background does it.
        v.requestPictureInPicture().then(() => reply({ result: "ok" }), () => reply({ result: "ask" }));
        return true;
      }
      if (msg.action === "WINDOW_BACK" && floated) close();
    });

    // Drawn: the last animation frame. Checked by a timer, which keeps
    // running when frames stop; a late timer means a busy page, not a hidden one.
    let frameAt = performance.now();
    let checkAt = performance.now();
    let asked = false; // once per time away
    let watching = false; // frames are only asked for while it matters
    const needed = () => playing(getVideo()) || !!floated;
    const frame = () => {
      frameAt = performance.now();
      if ((watching = needed())) requestAnimationFrame(frame);
    };
    setInterval(() => {
      const now = performance.now();
      const late = now - checkAt > 600;
      checkAt = now;
      if (!watching) {
        if (!needed()) return;
        watching = true;
        frameAt = now;
        requestAnimationFrame(frame);
      }
      if (late) return;
      const away = document.visibilityState === "hidden" || now - frameAt > 1000;
      if (!away) {
        asked = false;
        // Shown again: close what being away opened.
        if (unseen && floated) close();
        unseen = false;
        return;
      }
      if (floated || document.pictureInPictureElement) {
        unseen = !!floated;
        return;
      }
      if (asked || !settings.autoPip || settings.audioOnly || !playing(getVideo())) return;
      asked = true;
      chrome.runtime.sendMessage({ action: "PLAYBACK_AWAY" }).catch(() => {});
    }, 250);
  }

  // ─── Settings ───
  async function save(patch) {
    const { ytt_playback_settings: saved } = await chrome.storage.local.get("ytt_playback_settings");
    await chrome.storage.local.set({ ytt_playback_settings: { ...core.DEFAULTS, ...saved, ...patch } });
  }
  function update(value, changed) {
    const was = settings;
    settings = { ...core.DEFAULTS, ...value };
    if (!changed || !cur) return;
    if (was.audioOnly !== settings.audioOnly || was.quality !== settings.quality) applyQuality();
    if (was.speed !== settings.speed || was.channelSpeed !== settings.channelSpeed) applySpeed();
    loadSegments(cur);
    paintAudioOnly();
  }
  const ready = chrome.storage.local.get("ytt_playback_settings").then((d) => update(d.ytt_playback_settings));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.ytt_playback_settings) update(changes.ytt_playback_settings.newValue, true);
  });
  ready.then(check);

  window.yttPlayback = {
    jump,
    jumpAt,
    isMusic: (id) => !!cur && cur.id === id && cur.music,
    get notice() { return last; },
  };
})();
