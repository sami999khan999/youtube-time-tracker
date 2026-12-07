// === Remote Player (background) ===
// The player always lives here, in an offscreen document, so opening and
// closing the popup never interrupts it. The popup's Player view shows a
// muted copy of the same video kept in step with this one: the picture.
// Both frames load the real YouTube watch page; player-frame.js inside them
// reports here.

const PLAYER_STATE_KEY = "ytt_player_state"; // { queue: [video], index, lastTime, source }
// source: { type: "playlist", id, name } when the queue came from a playlist.
const OFFSCREEN_URL = "offscreen/player.html";

let bgPort = null;          // port from the offscreen frame's content script
let bgStatus = null;        // its latest status
let bgStatusAt = 0;         // when it arrived
let bgLoading = false;      // an offscreen load is in flight
let bgLoadingAt = 0;
let bgPending = [];         // commands sent while it loads, run once it's up
let popupPage = null;       // port from the popup page: set while it's open
let popupFrame = null;      // port from the popup's picture frame
let mirrorId = null;        // video the picture frame was last told to load
let mirrorAt = 0;           // when
const streamTo = new Map(); // stream id -> the viewer's port (the popup)
let pipOn = false;          // the background video floats (picture-in-picture)
let playingVideo = null;    // { id, title, channel } of what the background plays

// Ask the background frame to stream its picture to a viewer (the popup), or
// to every open viewer. Each gets its own
// stream id; a new request replaces that viewer's old stream.
function requestStream(port) {
  if (!bgPort) return;
  for (const viewer of port ? [port] : [popupPage].filter(Boolean)) {
    stopStreamFor(viewer);
    const sid = Math.random().toString(36).slice(2);
    streamTo.set(sid, viewer);
    bgPort.postMessage({ cmd: "stream-start", sid });
  }
}
function stopStreamFor(viewer) {
  for (const [sid, p] of streamTo) {
    if (p !== viewer) continue;
    streamTo.delete(sid);
    bgPort?.postMessage({ cmd: "stream-stop", sid });
  }
}

async function getPlayerState() {
  const data = await chrome.storage.session.get(PLAYER_STATE_KEY);
  return data[PLAYER_STATE_KEY] || { queue: [], index: -1, lastTime: 0 };
}
async function setPlayerState(state) {
  await chrome.storage.session.set({ [PLAYER_STATE_KEY]: state });
}

let creatingOffscreen = null;
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen
      .createDocument({
        url: OFFSCREEN_URL,
        reasons: ["AUDIO_PLAYBACK", "IFRAME_SCRIPTING"],
        justification: "Plays YouTube audio in the background",
      })
      .finally(() => { creatingOffscreen = null; });
  }
  await creatingOffscreen;
}

// Watch-page URL for a player frame. The frame seeks to ytt_start itself
// (YouTube's &t= isn't reliable) and stays paused with ytt_paused.
// The playing frame also gets the chosen volume (0-100), so every new video
// starts at it.
let savedVolume = null;
chrome.storage.local.get("ytt_player_volume").then((r) => {
  if (typeof r.ytt_player_volume === "number") savedVolume = r.ytt_player_volume;
}).catch(() => {});
// Autoplay: when the last video ends, play the first suggested one (as on
// YouTube). Remembered across sessions.
let autoplayOn = true;
chrome.storage.local.get("ytt_player_autoplay").then((r) => {
  if (typeof r.ytt_player_autoplay === "boolean") autoplayOn = r.ytt_player_autoplay;
});
// Both can also arrive from another device through the GitHub sync.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const vol = changes.ytt_player_volume?.newValue;
  if (typeof vol === "number") savedVolume = vol;
  const auto = changes.ytt_player_autoplay?.newValue;
  if (typeof auto === "boolean") autoplayOn = auto;
});

function frameUrl(role, id, startAt = 0, paused = false) {
  let url = `https://www.youtube.com/watch?v=${id}&ytt_frame=${role}`;
  if (role === "bg" && savedVolume != null) url += `&ytt_vol=${savedVolume}`;
  if (startAt > 2) url += `&ytt_start=${Math.floor(startAt)}`;
  if (paused) url += "&ytt_paused=1";
  return url;
}

// Returns false when the video was already loaded (it only seeks).
async function bgOpen(video, startAt = 0) {
  playingVideo = video;
  // Same video already loaded: just seek, no reload.
  if (bgPort && bgStatus?.videoId === video.id) {
    bgPort.postMessage({ cmd: "seek", time: startAt });
    bgPort.postMessage({ cmd: "play" });
    return false;
  }
  // The video floats (picture-in-picture): change video in the same frame,
  // without reloading it (that would close the floating video).
  if (bgPort && pipOn) {
    bgStatus = null;
    bgPort.postMessage({ cmd: "load-video", id: video.id, start: startAt, video });
    return true;
  }
  // Let go of the old frame now. Until the new page replaces it, it still
  // reports (and streams) the previous video; taken as current, that put the
  // previous video back in the popup's picture.
  bgPort = null;
  bgLoading = true;
  bgLoadingAt = Date.now();
  bgPending = [];
  bgStatus = null;
  await ensureOffscreen();
  await chrome.runtime.sendMessage({ target: "offscreen", type: "load", url: frameUrl("bg", video.id, startAt) }).catch(() => {});
  return true;
}

// Play a video; the popup's picture follows. `focus` switches the popup to
// its Player view: only for a video the user just picked, not when the list
// moves on by itself (a video ended, a keyboard shortcut). Without a time it
// starts where it was left (playback-bg.js).
async function playerOpen(video, startAt = resumePoint(video.id), focus = false) {
  const reloaded = await bgOpen(video, startAt);
  if (!reloaded && mirrorId === video.id) {
    if (focus) popupPage?.postMessage({ type: "focus" });
    return;
  }
  showInPopup(video, startAt, false, !focus);
}

async function playerPlay(video, startAt = resumePoint(video.id)) {
  let state = await getPlayerState();
  const existing = state.queue.findIndex((v) => v.id === video.id);
  if (existing >= 0) {
    state.index = existing;
  } else if (state.source?.type === "playlist") {
    // A video from outside the playlist doesn't join it: the playlist ends
    // and this plays on its own (with its suggestions to follow).
    state = { queue: [video], index: 0, lastTime: 0, source: null };
  } else {
    state.queue.splice(state.index + 1, 0, video);
    state.index += 1;
  }
  state.lastTime = startAt;
  await setPlayerState(state);
  return playerOpen(video, startAt, true);
}

// `auto`: the video ended by itself (Next was not pressed). Past the end of
// the list: more of a YouTube playlist if there is more, else a suggested
// video (when it ended by itself, only with Autoplay on).
async function playerStep(dir, auto = false) {
  let state = await getPlayerState();
  let next = state.index + dir;
  if (next < 0) return playerCommand({ cmd: "seek", time: 0 });
  if (next >= state.queue.length) {
    if (await extendPlaylist()) state = await getPlayerState();
    if (next >= state.queue.length) return auto && !autoplayOn ? undefined : playSuggested();
  }
  state.index = next;
  state.lastTime = 0;
  await setPlayerState(state);
  // Nearly at the end of a YouTube playlist: fetch more ahead of time.
  if (next >= state.queue.length - 2) extendPlaylist();
  return playerOpen(state.queue[next]);
}

// ─── More of a YouTube playlist ───
// A playlist starts with its first batches; a mix with the 25 or so YouTube
// gives at first. Near the end more are fetched: the rest of a playlist, or a
// mix's next batch (YouTube makes a mix longer from its last video on).
let extending = null;
const listDone = new Set(); // playlists already read to their end
function extendPlaylist() {
  return (extending ||= (async () => {
    try {
      const state = await getPlayerState();
      const src = state.source;
      if (src?.type !== "playlist" || !String(src.id).startsWith("yt:")) return 0;
      const listId = src.id.slice(3);
      const last = state.queue.at(-1);
      if (!last || listDone.has(listId)) return 0;
      const isMix = src.mix || /^RD/.test(listId);
      const found = isMix ? await ytData.fetchMixFrom(listId, last.id) : (await ytData.fetchPlaylist(listId, 60)).videos;
      // Re-read: the state may have moved on while fetching.
      const now = await getPlayerState();
      if (now.source?.id !== src.id) return 0;
      const have = new Set(now.queue.map((v) => v.id));
      const fresh = found
        .filter((v) => v.id && !have.has(v.id))
        .map(({ id, title, channel, length }) => ({ id, title, channel: channel || "", length }));
      if (!isMix) listDone.add(listId);
      if (!fresh.length) return 0;
      now.queue.push(...fresh);
      await setPlayerState(now);
      return fresh.length;
    } catch (e) {
      console.warn("Player: couldn't load more of the playlist:", e);
      return 0;
    } finally {
      extending = null;
    }
  })());
}

// ─── Suggested videos ───
const relatedCache = new Map(); // videoId -> suggested videos
async function relatedFor(id) {
  if (relatedCache.has(id)) return relatedCache.get(id);
  // Tried twice: a failed fetch (network, a hiccup) isn't remembered.
  let list = await ytData.fetchRelated(id).catch(() => []);
  if (!list.length) list = await ytData.fetchRelated(id).catch(() => []);
  if (list.length) {
    if (relatedCache.size > 30) relatedCache.delete(relatedCache.keys().next().value);
    relatedCache.set(id, list);
  }
  return list;
}
// Play the first suggested video that hasn't played yet. After a playlist
// ends it plays on its own; otherwise it joins Up Next.
async function playSuggested() {
  const state = await getPlayerState();
  const current = state.queue[state.index];
  if (!current) return;
  const played = new Set(state.queue.map((v) => v.id));
  const pick = (await relatedFor(current.id)).find((v) => !played.has(v.id));
  if (!pick) return;
  const video = { id: pick.id, title: pick.title, channel: pick.channel || "", length: pick.length };
  const now = await getPlayerState();
  if (now.source?.type === "playlist") {
    await setPlayerState({ queue: [video], index: 0, lastTime: 0, source: null });
  } else {
    now.queue.splice(now.index + 1, 0, video);
    now.index += 1;
    now.lastTime = 0;
    await setPlayerState(now);
  }
  return playerOpen(video);
}

async function playerCommand(command) {
  if (bgPort) {
    bgPort.postMessage(command);
    return;
  }
  // The frame is still loading: run it once it's up (unless the load seems
  // to have failed; then Play below loads it again).
  if (bgLoading && Date.now() - bgLoadingAt < 15000) {
    bgPending.push(command);
    return;
  }
  // No frame (Chrome closes a silent offscreen document after a while):
  // resuming reloads the current video where it stopped.
  if (command.cmd === "play" || command.cmd === "toggle") {
    const state = await getPlayerState();
    const current = state.queue[state.index];
    if (current) await playerOpen(current, state.lastTime);
  }
}

// ─── Sleep timer ───
// Pauses the player after a while, or when the current video ends. An alarm,
// so it still goes off if Chrome has put this script to sleep meanwhile.
const SLEEP_KEY = "ytt_sleep";
let sleep = null; // { at: timestamp } | { end: true }
chrome.storage.session.get(SLEEP_KEY).then((d) => (sleep = d[SLEEP_KEY] || null));
async function setSleep(next) {
  sleep = next;
  await chrome.alarms.clear(SLEEP_KEY);
  if (next?.at) await chrome.alarms.create(SLEEP_KEY, { when: next.at });
  await chrome.storage.session.set({ [SLEEP_KEY]: next });
}
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== SLEEP_KEY) return;
  setSleep(null);
  playerCommand({ cmd: "pause" });
});

async function playerStop() {
  setSleep(null);
  bgPort = null;
  bgStatus = null;
  bgLoading = false;
  bgPending = [];
  mirrorId = null;
  pipOn = false;
  popupPage?.postMessage({ type: "stop" });
  if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument();
  await setPlayerState({ queue: [], index: -1, lastTime: 0 });
}

// Remember where the player is, to resume there later.
async function savePosition(status) {
  const state = await getPlayerState();
  if (state.queue[state.index]?.id !== status.videoId) return;
  if (Math.abs((state.lastTime || 0) - status.currentTime) > 2) {
    state.lastTime = status.currentTime;
    await setPlayerState(state);
  }
}
// The video reached its end: the next in the list, or (with Autoplay) a
// suggested one. Once per ending: both the "ended" message and the status
// heartbeat report it.
let endedFor = null;
function onEnded(videoId) {
  if (!videoId || endedFor === videoId) return;
  endedFor = videoId;
  if (sleep?.end) return void setSleep(null); // the sleep timer: stop after this video
  return playerStep(1, true);
}

// Keep the popup's muted picture in step with the player: same video, same
// play/pause, within a second.
function syncPicture(pic) {
  const bg = bgStatus;
  if (!popupFrame || !pic || !bg?.videoId || bg.adShowing || pic.adShowing) return;
  if (pic.videoId !== bg.videoId) {
    // Load it, unless that's already under way. A load that hasn't shown up
    // after a few seconds is asked for again.
    if (mirrorId !== bg.videoId || Date.now() - mirrorAt > 6000) {
      showInPopup({ id: bg.videoId, title: bg.title, channel: bg.channel }, bg.currentTime, bg.paused, true);
    }
    return;
  }
  if (pic.paused !== bg.paused) popupFrame.postMessage({ cmd: bg.paused ? "pause" : "play" });
  if (!pic.duration) return;
  const now = bg.paused ? bg.currentTime : bg.currentTime + (Date.now() - bgStatusAt) / 1000;
  if (Math.abs(pic.currentTime - now) > 1) popupFrame.postMessage({ cmd: "seek", time: now + (bg.paused ? 0 : 0.3) });
}
let pictureStatus = null;

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "player-frame:bg") {
    bgPort = port;
    bgLoading = false;
    bgPending.splice(0).forEach((c) => port.postMessage(c));
    port.onMessage.addListener((msg) => {
      // A frame being replaced still talks for a moment: only the current
      // one counts. Its picture too: a stream from it would be the previous
      // video.
      if (port !== bgPort) return;
      if (msg.type === "status") {
        bgStatus = msg.status;
        bgStatusAt = Date.now();
        pipOn = !!msg.status.pip;
        savePosition(msg.status);
        if (msg.status.ended) onEnded(msg.status.videoId);
        // Played again from the start: it can end again.
        else if (endedFor === msg.status.videoId && msg.status.currentTime < msg.status.duration - 2) endedFor = null;
        syncPicture(pictureStatus);
      } else if (msg.type === "ended") onEnded(msg.videoId || bgStatus?.videoId);
      else if (msg.type === "stream-offer") streamTo.get(msg.sid)?.postMessage({ type: "stream-offer", sdp: msg.sdp, sid: msg.sid });
      else if (msg.type === "stream-error") streamTo.get(msg.sid)?.postMessage({ type: "stream-failed" });
    });
    // A new video loads a new frame: stream that one (its old streams died
    // with the old frame).
    streamTo.clear();
    requestStream();
    port.onDisconnect.addListener(() => {
      if (bgPort === port) { bgPort = null; bgStatus = null; pipOn = false; }
    });
  } else if (port.name === "player-frame:popup") {
    popupFrame = port;
    pictureStatus = null;
    port.onMessage.addListener((msg) => {
      if (msg.type !== "status") return;
      pictureStatus = msg.status;
      syncPicture(msg.status);
    });
    port.onDisconnect.addListener(() => { if (popupFrame === port) { popupFrame = null; pictureStatus = null; } });
  } else if (port.name === "popup-page") {
    popupPage = port;
    mirrorId = null;
    showCurrentInPopup();
    requestStream(port);
    port.onMessage.addListener((msg) => viewerMessage(port, msg));
    port.onDisconnect.addListener(() => {
      stopStreamFor(port);
      if (popupPage !== port) return;
      popupPage = null;
      popupFrame = null;
      pictureStatus = null;
      mirrorId = null;
    });
  }
});

// ─── Floating video ───
// Chrome's own picture-in-picture, on the background player's video: it
// floats on top of every window and keeps playing with no YouTube tab open.
// Chrome only opens it for a click in the frame that owns the video (its
// media controls can, being Chrome). The click comes from the popup or a
// shortcut, so it's given to that frame through chrome.debugger: attached
// for a moment, it runs requestPictureInPicture() as if clicked there.
// (While attached, Chrome shows its "started debugging this browser" bar.)
// Closing the floating video pauses it, as Chrome does.
let pipBusy = false;
async function togglePip() {
  if (pipBusy) return { success: false, error: "busy" };
  if (pipOn && bgPort) {
    bgPort.postMessage({ cmd: "exit-pip" });
    return { success: true, pip: false };
  }
  const state = await getPlayerState();
  if (!state.queue[state.index]) return { success: false, error: "Play something first" };
  pipBusy = true;
  try {
    // Nothing loaded (Chrome closes a silent offscreen player after a
    // while): load it, playing, and wait for it.
    if (!bgPort) {
      await playerCommand({ cmd: "play" });
      for (let i = 0; i < 40 && !(bgPort && bgStatus?.duration > 0); i++) await new Promise((r) => setTimeout(r, 250));
      if (!bgPort) return { success: false, error: "The player didn't start" };
    }
    const result = await pipInFrame();
    if (result !== "ok") return { success: false, error: result };
    return { success: true, pip: true };
  } finally {
    pipBusy = false;
  }
}

// Attach to the offscreen document, find its YouTube frame, and float the
// video from inside it with a user gesture. Detaches straight after.
async function pipInFrame() {
  const doc = (await chrome.debugger.getTargets()).find((t) => t.url === chrome.runtime.getURL(OFFSCREEN_URL));
  if (!doc) return "The player isn't running";
  const target = { targetId: doc.id };
  const frames = [];
  const onEvent = (src, method, params) => {
    if (src.targetId === doc.id && method === "Target.attachedToTarget") frames.push(params);
  };
  chrome.debugger.onEvent.addListener(onEvent);
  try {
    await chrome.debugger.attach(target, "1.3");
  } catch (e) {
    chrome.debugger.onEvent.removeListener(onEvent);
    return `Couldn't reach the player: ${e.message || e}`;
  }
  try {
    await chrome.debugger.sendCommand(target, "Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    let frame = null;
    for (let i = 0; i < 20 && !frame; i++) {
      frame = frames.find((f) => /[?&]ytt_frame=bg\b/.test(f.targetInfo?.url || ""));
      if (!frame) await new Promise((r) => setTimeout(r, 100));
    }
    if (!frame) return "The player isn't ready yet";
    const expression = `(async () => {
      const v = document.querySelector("#movie_player video.html5-main-video") || document.querySelector("video");
      if (!v) return "The video isn't ready yet";
      // Still loading: wait for it (a few seconds at most).
      if (v.readyState < 1) await new Promise((r) => { v.addEventListener("loadedmetadata", r, { once: true }); setTimeout(r, 5000); });
      if (v.readyState < 1) return "The video isn't ready yet";
      v.disablePictureInPicture = false;
      if (v.paused) await v.play().catch(() => {});
      await v.requestPictureInPicture();
      return "ok";
    })().catch((e) => String(e && e.message || e))`;
    const r = await chrome.debugger.sendCommand({ ...target, sessionId: frame.sessionId }, "Runtime.evaluate", { expression, awaitPromise: true, userGesture: true, returnByValue: true });
    return r?.result?.value || r?.exceptionDetails?.text || "Chrome didn't allow it";
  } catch (e) {
    return String(e?.message || e);
  } finally {
    chrome.debugger.onEvent.removeListener(onEvent);
    chrome.debugger.detach(target).catch(() => {});
  }
}

// From a viewer: its answer to the stream offer, or a request for a new one.
function viewerMessage(port, msg) {
  if (msg.type === "stream-answer" && streamTo.get(msg.sid) === port) bgPort?.postMessage({ cmd: "stream-answer", sdp: msg.sdp, sid: msg.sid });
  else if (msg.type === "stream-request") requestStream(port);
}

// Tell the popup which video to show (muted, at this spot). `sync` loads it
// quietly; otherwise the popup switches to its Player view.
function showInPopup(video, time, paused, sync) {
  if (!popupPage) return;
  mirrorId = video.id;
  mirrorAt = Date.now();
  popupPage.postMessage({ type: "load", sync, video, url: frameUrl("popup", video.id, time, paused) });
}
// Popup opened: show what's playing (or paused) in the background.
async function showCurrentInPopup() {
  const state = await getPlayerState();
  const current = state.queue[state.index];
  if (!current) return;
  const live = bgStatus?.videoId === current.id ? bgStatus : null;
  showInPopup(current, live ? live.currentTime : state.lastTime || 0, live ? live.paused : true, true);
}

async function handlePlayerMessage(request) {
  const state = await getPlayerState();
  switch (request.action) {
    case "PLAYER_PLAY":
      await playerPlay(request.video, request.startAt);
      return { success: true };
    case "PLAYER_ENQUEUE": {
      const current = state.queue[state.index];
      if (current && current.id === request.video.id) return { success: true, result: "playing" };
      // Already in the queue (played or upcoming): move it to the end.
      const i = state.queue.findIndex((v) => v.id === request.video.id);
      if (i >= 0) {
        state.queue.splice(i, 1);
        if (i < state.index) state.index -= 1;
      }
      state.queue.push(request.video);
      await setPlayerState(state);
      // Nothing playing yet: start with it.
      if (!current && !bgPort && !bgLoading) {
        await playerStep(1);
        return { success: true, result: "started" };
      }
      return { success: true, result: "queued" };
    }
    case "PLAYER_PLAY_LIST": {
      // A playlist replaces Up Next and starts at `index`.
      const videos = (request.videos || []).filter((v) => v?.id);
      if (!videos.length) return { success: false };
      const index = Math.min(Math.max(0, request.index || 0), videos.length - 1);
      const source = request.source?.id
        ? { type: "playlist", id: request.source.id, name: request.source.name || "", mix: !!request.source.mix }
        : null;
      if (source) listDone.delete(String(source.id).slice(3));
      await setPlayerState({ queue: videos, index, lastTime: 0, source });
      await playerOpen(videos[index], request.startAt, true);
      if (index >= videos.length - 2) extendPlaylist();
      return { success: true };
    }
    case "PLAYER_REMOVE": {
      const i = state.queue.findIndex((v) => v.id === request.id);
      if (i >= 0) {
        state.queue.splice(i, 1);
        if (i < state.index) state.index -= 1;
        await setPlayerState(state);
      }
      return { success: true };
    }
    case "PLAYER_NEXT":
      await playerStep(1);
      return { success: true };
    case "PLAYER_PREV":
      await playerStep(-1);
      return { success: true };
    case "PLAYER_CMD":
      if (request.cmd === "volume") {
        savedVolume = Math.round(Math.min(1, Math.max(0, +request.volume || 0)) * 100);
        chrome.storage.local.set({ ytt_player_volume: savedVolume }).catch(() => {});
      }
      await playerCommand(request);
      return { success: true };
    case "PLAYER_SLEEP":
      // { minutes } | { end: true } (after this video) | neither: off
      await setSleep(request.end ? { end: true } : request.minutes > 0 ? { at: Date.now() + request.minutes * 60000 } : null);
      return { success: true, sleep };
    case "PLAYER_AUTOPLAY":
      autoplayOn = !!request.on;
      chrome.storage.local.set({ ytt_player_autoplay: autoplayOn }).catch(() => {});
      return { success: true, autoplay: autoplayOn };
    case "PLAYER_NET_BACK":
      // From the offscreen page when the network returns: reload its frame
      // only if it never connected (it was loaded while offline). A frame
      // that did connect recovers by itself.
      return { reload: !bgPort && bgLoading && !!state.queue[state.index] };
    case "PLAYER_STATUS": {
      const current = state.queue[state.index];
      const live = bgStatus;
      return {
        active: !!(current || bgPort || bgLoading),
        // Only "loading" while a player is actually starting up; with
        // nothing loaded it's just paused where it was left.
        loading: !live ? !!(bgPort || bgLoading) : !!current && live.videoId !== current.id,
        ...(live || { paused: true, currentTime: state.lastTime || 0, duration: 0, volume: 1 }),
        queue: state.queue,
        index: state.index,
        source: state.source || null,
        autoplay: autoplayOn,
        sleep,
      };
    }
    case "PLAYER_SHOW": {
      // Open what's playing in a normal tab, at the same spot.
      const current = state.queue[state.index];
      const live = bgStatus;
      const id = live?.videoId || current?.id;
      if (id) {
        const t = Math.floor(live?.currentTime || state.lastTime || 0);
        playerCommand({ cmd: "pause" });
        await chrome.tabs.create({ url: `https://www.youtube.com/watch?v=${id}&t=${t}s` });
      }
      return { success: true };
    }
    case "PLAYER_PIP":
      return togglePip();
    case "PLAYER_STOP":
      await playerStop();
      return { success: true };
    default:
      return { error: "Unknown player action" };
  }
}

chrome.commands.onCommand.addListener((command) => {
  if (command === "player-toggle") playerCommand({ cmd: "toggle" });
  else if (command === "player-next") playerStep(1);
  else if (command === "player-prev") playerStep(-1);
});

// YouTube refuses to be framed (X-Frame-Options / CSP frame-ancestors). Drop
// those headers, but only for frames this extension itself loads.
chrome.declarativeNetRequest?.updateSessionRules({
  removeRuleIds: [153, 154],
  addRules: [{
    id: 153,
    priority: 1,
    action: {
      type: "modifyHeaders",
      responseHeaders: [
        { header: "x-frame-options", operation: "remove" },
        { header: "content-security-policy", operation: "remove" },
      ],
    },
    condition: {
      urlFilter: "||youtube.com/",
      resourceTypes: ["sub_frame"],
      initiatorDomains: [chrome.runtime.id],
    },
  }, {
    // The popup's Browse feed pages through YouTube's own API (youtubei); it
    // only answers signed-in requests that come from youtube.com.
    id: 154,
    priority: 1,
    action: {
      type: "modifyHeaders",
      requestHeaders: [
        { header: "origin", operation: "set", value: "https://www.youtube.com" },
        { header: "referer", operation: "set", value: "https://www.youtube.com/" },
      ],
    },
    condition: {
      urlFilter: "||youtube.com/youtubei/",
      resourceTypes: ["xmlhttprequest"],
      initiatorDomains: [chrome.runtime.id],
    },
  }],
})?.catch((e) => console.warn("Player: frame rule failed:", e));
