// === Playback (background): what the pages can't look up themselves ===

let playbackSettings = { ...yttPlaybackCore.DEFAULTS };
chrome.storage.local.get("ytt_playback_settings").then((d) => {
  playbackSettings = { ...yttPlaybackCore.DEFAULTS, ...d.ytt_playback_settings };
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.ytt_playback_settings)
    playbackSettings = { ...yttPlaybackCore.DEFAULTS, ...changes.ytt_playback_settings.newValue };
});

// Where a video was left, if it should start there.
const resumePoint = (id) => (playbackSettings.resume ? yttPlaybackCore.resumeFromHistory(allHistory, id) : 0);

// Promotions inside a video, marked by SponsorBlock's community. Only the
// first 4 characters of the id's hash are sent, and the answer holds every
// video that shares them: the service never learns which one is being watched.
const sponsorCache = new Map(); // videoId -> [[start, end]]
async function sponsorSegments(id) {
  if (sponsorCache.has(id)) return sponsorCache.get(id);
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
  const prefix = [...new Uint8Array(buf)].slice(0, 2).map((b) => b.toString(16).padStart(2, "0")).join("");
  const query = new URLSearchParams({ categories: '["sponsor","selfpromo"]', actionTypes: '["skip"]' });
  const res = await fetch(`https://sponsor.ajay.app/api/skipSegments/${prefix}?${query}`, { credentials: "omit" });
  // 404: nothing marked for any of them.
  if (!res.ok && res.status !== 404) throw new Error(`SponsorBlock: ${res.status}`);
  const list = res.ok ? await res.json() : [];
  const segments = (list.find((v) => v.videoID === id)?.segments || [])
    .filter((s) => s.segment[1] - s.segment[0] > 1)
    .map((s) => s.segment)
    .sort((a, b) => a[0] - b[0]);
  if (sponsorCache.size > 100) sponsorCache.delete(sponsorCache.keys().next().value);
  sponsorCache.set(id, segments);
  return segments;
}

async function handlePlaybackMessage(request, sender) {
  switch (request.action) {
    case "PLAYBACK_AWAY":
      // Its window is no longer drawn (another workspace, minimized, covered).
      // A tab switched away from is Chrome's to float, not ours.
      if (sender.tab?.active && playbackSettings.autoPip) await floatLeft(sender.tab, "unseen");
      return { ok: true };
    case "PLAYBACK_RESUME":
      return { time: resumePoint(request.id) };
    case "PLAYBACK_SPONSORS":
      return { segments: await sponsorSegments(request.id) };
    case "PLAYBACK_HEAT":
      return { markers: await ytData.fetchHeat(request.id) };
    default:
      return { error: "Unknown playback action" };
  }
}

// ─── Floating when the window is left ───
// Chrome floats a video when its tab is left, not when its window is. So when
// the focus moves, a video playing in a window that lost it floats, and goes
// back when its window has the focus again.
const focusedWindow = async () => (await chrome.windows.getAll()).find((w) => w.focused)?.id ?? null;
let focusTimer = 0;
chrome.windows.onFocusChanged.addListener(() => {
  // Moving between two Chrome windows passes through "none": wait for it to settle.
  clearTimeout(focusTimer);
  focusTimer = setTimeout(() => followFocus().catch(() => {}), 300);
});
async function followFocus() {
  if (popupPage) return; // it's our own popup that took the focus
  const focused = await focusedWindow();
  const tabs = await chrome.tabs.query({ active: true, url: "*://www.youtube.com/*" });
  for (const tab of tabs.filter((t) => t.windowId === focused)) tellTab(tab, "WINDOW_BACK");
  if (!playbackSettings.autoPip) return;
  // Only one video can float: the one you can hear comes first.
  const left = tabs.filter((t) => t.windowId !== focused).sort((a, b) => b.audible - a.audible);
  for (const tab of left) {
    if (!(await floatLeft(tab, "focus"))) continue;
    // Came back in the meantime.
    if ((await focusedWindow()) === tab.windowId) tellTab(tab, "WINDOW_BACK");
    return;
  }
}
const tellTab = (tab, action, why) => chrome.tabs.sendMessage(tab.id, { action, why }, { frameId: 0 }).catch(() => null);
// Asks the page whether its video should float, and floats it. True if it did.
const floating = new Set(); // tab ids being floated
async function floatLeft(tab, why) {
  if (floating.has(tab.id)) return false;
  floating.add(tab.id);
  try {
    const result = (await tellTab(tab, "WINDOW_LEFT", why))?.result;
    if (result === "ask") await floatTab(tab.id);
    return result === "ok" || result === "ask";
  } finally {
    floating.delete(tab.id);
  }
}
// Chrome only floats a video for a click on its page: given through
// chrome.debugger, as for the background player (togglePip in player-bg.js).
async function floatTab(tabId) {
  const target = { tabId };
  await chrome.debugger.attach(target, "1.3");
  try {
    await chrome.debugger.sendCommand(target, "Runtime.evaluate", {
      expression: `document.querySelector("#movie_player video.html5-main-video")?.requestPictureInPicture().then(() => "ok", String)`,
      awaitPromise: true,
      userGesture: true,
      returnByValue: true,
    });
  } finally {
    chrome.debugger.detach(target).catch(() => {});
  }
}
