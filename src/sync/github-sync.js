// === GitHub Sync (background) ===
// Keeps this browser's data in a file in a private GitHub repo and merges in
// what other browsers put there. The merge rules are in sync-merge.js; this
// file does the GitHub calls, the schedule and the bookkeeping.
//
// Storage (chrome.storage.local, this device only, never in backups):
//   ytt_github_sync_settings  { enabled, repo: "owner/name", branch, path, token,
//                               auth: { login, refreshToken, expiresAt },
//                               intervalValue, intervalUnit, deviceName }
//   ytt_github_sync_status    { running, lastSync, lastError, lastPushed, devices,
//                               deviceList: [{ id, name, updatedAt, current }] }
//   ytt_sync_device           { id }
//   ytt_sync_state            { remote: {deviceId: history}, deleted, settingsBase, knownPlaylists,
//                               nameBase: this browser's name as last agreed with the file }
//
// Uses allHistory, getDayKey, cleanupOldHistory, retentionSettings,
// broadcastHistoryToTabs (background.js) and loadPlaylists/changePlaylists
// (playlists-bg.js), which are in the same bundle.

// "Sign in with GitHub" uses a GitHub App (Device Flow enabled, Repository
// permission Contents: Read and write, installed on the sync repo only).
// Only its public Client ID is needed; there is no secret.
const GH_APP = {
  clientId: "Iv23liiWyEgFeI5OMArf",
  slug: "ytt-sync", // github.com/apps/<slug>
};
const ghInstallUrl = () => (GH_APP.slug ? `https://github.com/apps/${GH_APP.slug}/installations/new` : "");

const GH_SETTINGS_KEY = "ytt_github_sync_settings";
const GH_STATUS_KEY = "ytt_github_sync_status";
const GH_ALARM = "ytt_github_sync";
const GH_DEFAULTS = {
  enabled: false,
  repo: "",
  branch: "main",
  path: "ytt-sync.json",
  token: "",
  intervalValue: 15,
  intervalUnit: "minutes",
  deviceName: "",
};
// Settings that follow you between devices. Backup settings go too, minus
// lastReminderTime (when this browser last showed the download reminder).
// Left out on purpose, because each screen or browser needs its own: sidebar
// width, the sidebar button's and the mini player's positions, which view was
// open last, and Chrome's own shortcuts (chrome://extensions/shortcuts, which
// an extension can't set).
const GH_SHARED_KEYS = [
  "ytt_shorts_settings",
  "ytt_break_settings",
  "ytt_backup_settings",
  "ytt_retention_settings",
  "ytt_dislike_settings",
  "ytt_opacity_settings",
  "ytt_smart_fullscreen_settings",
  "ytt_suggestions_settings",
  "ytt_focus_settings",
  "ytt_keybind_settings",
  "ytt_adblock_settings",
  "ytt_playback_settings",
  "ytt_list_view",
  "ytt_player_volume",
  "ytt_player_autoplay",
];

let syncState = { remote: {}, deleted: { videos: {}, clearedAt: 0 }, settingsBase: {}, knownPlaylists: null };
const syncStateReady = chrome.storage.local.get("ytt_sync_state").then((d) => {
  if (d.ytt_sync_state) syncState = { ...syncState, ...d.ytt_sync_state };
});
const saveSyncState = () => chrome.storage.local.set({ ytt_sync_state: syncState });

async function ghSettings() {
  const d = await chrome.storage.local.get(GH_SETTINGS_KEY);
  return { ...GH_DEFAULTS, ...(d[GH_SETTINGS_KEY] || {}) };
}

async function ghDevice() {
  const d = await chrome.storage.local.get("ytt_sync_device");
  if (d.ytt_sync_device?.id) return d.ytt_sync_device;
  const device = { id: "dev_" + crypto.randomUUID().slice(0, 8) };
  await chrome.storage.local.set({ ytt_sync_device: device });
  return device;
}

async function setGhStatus(patch) {
  const d = await chrome.storage.local.get(GH_STATUS_KEY);
  const status = { ...(d[GH_STATUS_KEY] || {}), ...patch };
  await chrome.storage.local.set({ [GH_STATUS_KEY]: status });
  return status;
}

// ─── GitHub REST ───

function ghCheckConfig(cfg) {
  const repo = String(cfg.repo || "").trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Set the repo as owner/name");
  if (!cfg.token) throw new Error("Sign in with GitHub first");
  const path = String(cfg.path || GH_DEFAULTS.path).trim().replace(/^\/+/, "") || GH_DEFAULTS.path;
  return { ...cfg, repo, path, branch: String(cfg.branch || "").trim() || "main" };
}

async function ghFetch(cfg, method, url, body, accept = "application/vnd.github+json") {
  let res;
  try {
    res = await fetch("https://api.github.com" + url, {
      method,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: accept,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Couldn't reach GitHub (offline?)");
  }
  return res;
}

async function ghFail(res, what) {
  let msg = "";
  try {
    msg = (await res.json()).message || "";
  } catch {}
  if (res.status === 401) return new Error("GitHub signed this browser out; sign in again");
  if (res.status === 403) return new Error(`Not allowed to ${what}: install the app on this repo with Contents: Read and write${msg ? ` (${msg})` : ""}`);
  if (res.status === 404)
    return new Error(`Repo not found, or the app isn't installed on it${ghInstallUrl() ? `. Install it: ${ghInstallUrl()}` : ""}`);
  return new Error(`GitHub error ${res.status}${msg ? `: ${msg}` : ""}`);
}

const ghContentsUrl = (cfg) => `/repos/${cfg.repo}/contents/${cfg.path.split("/").map(encodeURIComponent).join("/")}`;

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function base64ToUtf8(b64) {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

// The sync file and its sha (null when it doesn't exist yet).
async function ghReadFile(cfg) {
  const res = await ghFetch(cfg, "GET", `${ghContentsUrl(cfg)}?ref=${encodeURIComponent(cfg.branch)}`);
  if (res.status === 404) {
    // No file yet, or no repo? Ask about the repo to tell them apart.
    const repoRes = await ghFetch(cfg, "GET", `/repos/${cfg.repo}`);
    if (!repoRes.ok) throw await ghFail(repoRes, "read the repo");
    return { file: syncMerge.emptyFile(), sha: null, empty: (await repoRes.json()).size === 0 };
  }
  if (!res.ok) throw await ghFail(res, "read the repo");
  const meta = await res.json();
  let text;
  if (meta.content && meta.encoding === "base64") text = base64ToUtf8(meta.content);
  else {
    // Over 1 MB the contents API leaves the content out; fetch the blob.
    const blob = await ghFetch(cfg, "GET", `/repos/${cfg.repo}/git/blobs/${meta.sha}`, null, "application/vnd.github.raw");
    if (!blob.ok) throw await ghFail(blob, "read the repo");
    text = await blob.text();
  }
  return { file: syncMerge.parseFile(text), sha: meta.sha, empty: false };
}

// Returns "ok" or "conflict" (someone else wrote first).
async function ghWriteFile(cfg, file, sha, deviceName, emptyRepo) {
  const body = {
    message: `Sync from ${deviceName}`,
    content: utf8ToBase64(JSON.stringify(file)),
    ...(sha ? { sha } : {}),
    // A brand-new repo has no branch yet; the first commit makes the default one.
    ...(emptyRepo ? {} : { branch: cfg.branch }),
  };
  const res = await ghFetch(cfg, "PUT", ghContentsUrl(cfg), body);
  if (res.ok) return "ok";
  if (res.status === 409) return "conflict";
  if (res.status === 422) {
    const msg = (await res.clone().json().catch(() => ({}))).message || "";
    if (/sha/i.test(msg)) return "conflict";
  }
  throw await ghFail(res, "write to the repo");
}

// ─── Sync ───

const stripDeviceOnly = (key, value) => {
  if (key !== "ytt_backup_settings" || !value) return value;
  const { lastReminderTime, ...rest } = value;
  return rest;
};

async function readSharedSettings() {
  const d = await chrome.storage.local.get(GH_SHARED_KEYS);
  const out = {};
  for (const k of GH_SHARED_KEYS) if (d[k] !== undefined) out[k] = stripDeviceOnly(k, d[k]);
  return out;
}

async function applySharedSettings(values) {
  const keys = Object.keys(values);
  if (!keys.length) return;
  const current = await chrome.storage.local.get(keys);
  const write = {};
  for (const k of keys) {
    write[k] = values[k];
    if (k === "ytt_backup_settings" && current[k]?.lastReminderTime != null)
      write[k] = { ...values[k], lastReminderTime: current[k].lastReminderTime };
  }
  // background.js and the open tabs pick these up through storage.onChanged.
  await chrome.storage.local.set(write);
}

// mode "sync": upload this device's data and take in everyone else's.
// mode "push": upload only; nothing on this device changes.
// drop: device ids to take out of the file (only ever this browser's own).
// rename: { deviceId: name } for other browsers' entries.
async function githubSyncOnce(mode, drop = [], rename = {}) {
  await syncStateReady;
  await loadPromise;
  const cfg = ghCheckConfig(await ghFreshSettings());
  const device = await ghDevice();
  const localName = cfg.deviceName || "This browser";

  for (let attempt = 0; attempt < 4; attempt++) {
    const { file, sha, empty } = await ghReadFile(cfg);
    // Renamed from another browser: take the file's name, unless this one
    // was renamed here too since the two last agreed (then this one wins).
    const prev = file.devices[device.id];
    const renamedThere = !!prev?.name && prev.name !== localName && syncState.nameBase === localName;
    const deviceName = renamedThere ? prev.name : localName;
    const localSettings = await readSharedSettings();
    const localPlaylists = await loadPlaylists();

    // From here to the next await, nothing else can touch allHistory.
    const deleted = syncMerge.mergeDeleted(syncState.deleted, file.deleted);
    const tomb = (h) => syncMerge.applyTombstones(syncMerge.clone(h) || {}, deleted, getDayKey);
    const oldRemote = {};
    for (const [id, h] of Object.entries(syncState.remote || {})) oldRemote[id] = tomb(h);
    const own = tomb(syncMerge.subtractHistory(allHistory, syncMerge.sumHistories(Object.values(oldRemote))));
    let remote = oldRemote;
    if (mode === "sync") {
      remote = {};
      for (const [id, dev] of Object.entries(file.devices)) if (id !== device.id && !drop.includes(id) && dev?.history) remote[id] = tomb(dev.history);
    }
    allHistory = cleanupOldHistory(syncMerge.addHistory(own, syncMerge.sumHistories(Object.values(remote))), retentionSettings.duration);
    syncState.remote = remote;
    syncState.deleted = deleted;
    const historyWrite = chrome.storage.local.set({ ytt_history: allHistory, ytt_sync_state: syncState });

    const { result: settings, applyLocally } = syncMerge.mergeSettings(localSettings, file.shared.settings, syncState.settingsBase);
    const playlists = syncMerge.mergePlaylists(localPlaylists, file.shared.playlists, syncState.knownPlaylists);

    const next = {
      ...file,
      devices: { ...file.devices },
      shared: { settings, playlists },
      deleted,
    };
    if (!prev || prev.name !== deviceName || syncMerge.stable(prev.history) !== syncMerge.stable(own))
      next.devices[device.id] = { name: deviceName, updatedAt: Date.now(), history: own };
    for (const id of drop) if (id !== device.id) delete next.devices[id];
    for (const [id, name] of Object.entries(rename))
      if (id !== device.id && next.devices[id]) next.devices[id] = { ...next.devices[id], name };
    await historyWrite;
    broadcastHistoryToTabs();

    if (mode === "sync") {
      await applySharedSettings(applyLocally);
      if (syncMerge.stable(playlists) !== syncMerge.stable(localPlaylists))
        await changePlaylists((db) => {
          db.order = playlists.order;
          db.lists = playlists.lists;
        });
    }

    const changed = !sha || syncMerge.stable(next) !== syncMerge.stable(file);
    if (changed && (await ghWriteFile(cfg, next, sha, deviceName, empty)) === "conflict") continue;

    if (renamedThere) await chrome.storage.local.set({ [GH_SETTINGS_KEY]: { ...(await ghSettings()), deviceName } });
    if (syncState.nameBase !== deviceName) {
      syncState.nameBase = deviceName;
      await saveSyncState();
    }

    if (mode === "sync") {
      syncState.settingsBase = settings;
      syncState.knownPlaylists = Object.keys(playlists.lists);
      await saveSyncState();
    }
    const devices = Object.entries(next.devices).map(([id, d]) => (id === device.id ? `${d.name} (this one)` : d.name));
    return { pushed: changed, devices, deviceList: ghDeviceList(next, device.id), file: next };
  }
  throw new Error("Other devices kept writing at the same time; try again");
}

// The browsers in the sync file, for the "This Browser" picker.
const ghDeviceList = (file, currentId) =>
  Object.entries(file.devices || {})
    .map(([id, d]) => ({ id, name: d?.name || "Unnamed", updatedAt: d?.updatedAt || 0, current: id === currentId }))
    .sort((a, b) => b.current - a.current || b.updatedAt - a.updatedAt);

// Carry on as another browser in the file (after a reinstall, say). Nothing
// is lost and it can be undone: this browser's time so far stays in the file
// under its old entry, now counted as another browser's, and the chosen
// entry's time becomes this browser's own. An old entry with no time is
// taken out rather than left behind.
async function githubUseDeviceOnce(id) {
  const current = await ghDevice();
  if (id === current.id) return githubSyncOnce("sync");
  // First a full sync: our time is in the file and the target's is fresh here.
  const { file } = await githubSyncOnce("sync");
  const target = file.devices[id];
  if (!target) throw new Error("That browser isn't in the sync file any more");
  const ours = file.devices[current.id]?.history;
  const keepOld = !!ours && Object.keys(ours).length > 0;
  const remote = { ...syncState.remote };
  delete remote[id];
  if (keepOld) remote[current.id] = syncMerge.clone(ours);
  syncState.remote = remote;
  await saveSyncState();
  await chrome.storage.local.set({
    ytt_sync_device: { id },
    [GH_SETTINGS_KEY]: { ...(await ghSettings()), deviceName: target.name || "" },
  });
  return githubSyncOnce("sync", keepOld ? [] : [current.id]);
}

// Take another browser out of the sync file. keepTime: its watch time stays,
// now counted as this browser's own; otherwise it goes from every browser.
// (A browser that still syncs puts itself back, with whatever it still has.)
async function githubDeleteDeviceOnce(id, keepTime) {
  const current = await ghDevice();
  if (id === current.id) throw new Error("This browser can't delete itself; switch to another first");
  // First a full sync, so what we hold for it matches the file.
  const { file } = await githubSyncOnce("sync");
  if (!file.devices[id]) throw new Error("That browser isn't in the sync file any more");
  // Out of "the others' share": kept, it becomes ours; not kept, it's
  // subtracted as theirs and not added back.
  const before = syncState.remote;
  if (keepTime) {
    syncState.remote = { ...before };
    delete syncState.remote[id];
    await saveSyncState();
  }
  try {
    return await githubSyncOnce("sync", [id]);
  } catch (e) {
    // Not written. Kept time must go back to being theirs, or the next sync
    // would count it twice; dropped time just comes back from the file.
    if (keepTime) {
      syncState.remote = before;
      await saveSyncState();
    }
    throw e;
  }
}

// Rename a browser in the sync file. This one's name is just its setting; any
// other's is changed in the file, and that browser takes it on its next sync.
async function githubRenameDeviceOnce(id, name) {
  const current = await ghDevice();
  if (id === current.id) {
    await chrome.storage.local.set({ [GH_SETTINGS_KEY]: { ...(await ghSettings()), deviceName: name } });
    return githubSyncOnce("push");
  }
  const r = await githubSyncOnce("push", [], { [id]: name });
  if (!r.file.devices[id]) throw new Error("That browser isn't in the sync file any more");
  return r;
}

let ghQueue = Promise.resolve();
function githubSync(mode = "sync", job = () => githubSyncOnce(mode)) {
  const run = ghQueue.then(async () => {
    await setGhStatus({ running: true });
    try {
      const r = await job();
      return await setGhStatus({ running: false, lastSync: Date.now(), lastError: null, lastPushed: r.pushed, devices: r.devices, deviceList: r.deviceList });
    } catch (e) {
      console.warn("YTT GitHub sync:", e.message);
      return await setGhStatus({ running: false, lastError: e.message, lastErrorAt: Date.now() });
    }
  });
  ghQueue = run.catch(() => {});
  return run;
}

async function githubTest() {
  const cfg = ghCheckConfig(await ghFreshSettings());
  const res = await ghFetch(cfg, "GET", `/repos/${cfg.repo}`);
  if (!res.ok) throw await ghFail(res, "read the repo");
  const repo = await res.json();
  await ghReadFile(cfg);
  return repo.private
    ? `Connected to ${repo.full_name} (private).`
    : `Connected to ${repo.full_name} — warning: this repo is PUBLIC, so anyone can see your watch history. Make it private.`;
}

// ─── Sign in with GitHub (device flow) ───
// The page shows a short code; the person enters it at github.com/login/device
// and approves. Meanwhile the background asks GitHub every few seconds whether
// that happened. The pending sign-in is kept in session storage, so a restarted
// service worker carries on waiting.

const GH_PENDING_KEY = "ytt_gh_auth_pending";

async function ghOAuth(path, params) {
  let res;
  try {
    res = await fetch(`https://github.com/login/${path}`, {
      method: "POST",
      cache: "no-store",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: GH_APP.clientId, ...params }),
    });
  } catch {
    throw new Error("Couldn't reach GitHub (offline?)");
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok && !j.error) throw new Error(`GitHub sign-in error ${res.status}`);
  return j;
}

const ghPending = async () => (await chrome.storage.session.get(GH_PENDING_KEY))[GH_PENDING_KEY] || null;
const setGhPending = (p) => (p ? chrome.storage.session.set({ [GH_PENDING_KEY]: p }) : chrome.storage.session.remove(GH_PENDING_KEY));

async function ghAuthStart() {
  if (!GH_APP.clientId) throw new Error("Sign-in isn't set up yet: the GitHub App's Client ID is missing");
  const j = await ghOAuth("device/code", {});
  if (j.error) throw new Error(j.error_description || j.error);
  const pending = {
    userCode: j.user_code,
    deviceCode: j.device_code,
    url: j.verification_uri || "https://github.com/login/device",
    interval: Math.max(5, j.interval || 5),
    expiresAt: Date.now() + (j.expires_in || 900) * 1000,
  };
  await setGhPending(pending);
  ghAuthPoll();
  return { userCode: pending.userCode, url: pending.url };
}

let ghPolling = false;
async function ghAuthPoll() {
  if (ghPolling) return;
  ghPolling = true;
  try {
    for (;;) {
      const p = await ghPending();
      if (!p || p.error) return;
      if (Date.now() > p.expiresAt) return void (await setGhPending({ error: "The code expired. Try again." }));
      await new Promise((r) => setTimeout(r, p.interval * 1000));
      let j;
      try {
        j = await ghOAuth("oauth/access_token", { device_code: p.deviceCode, grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
      } catch {
        continue; // offline for a moment: keep waiting
      }
      if ((await ghPending())?.deviceCode !== p.deviceCode) return; // cancelled or restarted
      if (j.error === "authorization_pending") continue;
      if (j.error === "slow_down") {
        await setGhPending({ ...p, interval: p.interval + 5 });
        continue;
      }
      if (j.error) {
        const why = j.error === "access_denied" ? "Sign-in was cancelled on GitHub." : j.error === "expired_token" ? "The code expired. Try again." : j.error_description || j.error;
        return void (await setGhPending({ error: why }));
      }
      await ghSaveAuth(j);
      await setGhPending(null);
      return;
    }
  } finally {
    ghPolling = false;
  }
}
// A sign-in that was waiting when the service worker stopped.
chrome.storage.session?.get(GH_PENDING_KEY).then((d) => {
  if (d?.[GH_PENDING_KEY]?.deviceCode) ghAuthPoll();
});

async function ghSaveAuth(j) {
  const token = j.access_token;
  let login = "";
  const res = await ghFetch({ token }, "GET", "/user");
  if (res.ok) login = (await res.json()).login || "";
  const before = await ghSettings();
  const cfg = {
    ...before,
    token,
    auth: {
      login,
      refreshToken: j.refresh_token || null,
      expiresAt: j.expires_in ? Date.now() + j.expires_in * 1000 : null,
    },
  };
  if (!cfg.repo && login) cfg.repo = `${login}/youtube-data`;
  // Signing in means you want sync: switch it on the first time.
  if (!before.auth) cfg.enabled = true;
  await chrome.storage.local.set({ [GH_SETTINGS_KEY]: cfg });
  await setGhStatus({ lastError: null });
  await scheduleGithubSync();
  if (cfg.enabled && cfg.repo) githubSync("sync");
}

// Settings with a token that is still good, refreshing it first if it's about
// to expire (only when the app gives expiring tokens).
async function ghFreshSettings() {
  const cfg = await ghSettings();
  const a = cfg.auth;
  if (!cfg.token || !a?.expiresAt || Date.now() < a.expiresAt - 5 * 60e3) return cfg;
  const j = a.refreshToken ? await ghOAuth("oauth/access_token", { grant_type: "refresh_token", refresh_token: a.refreshToken }) : {};
  if (!j.access_token) {
    await chrome.storage.local.set({ [GH_SETTINGS_KEY]: { ...cfg, token: "", auth: null } });
    throw new Error("GitHub sign-in expired; sign in again");
  }
  const next = {
    ...cfg,
    token: j.access_token,
    auth: { ...a, refreshToken: j.refresh_token || a.refreshToken, expiresAt: j.expires_in ? Date.now() + j.expires_in * 1000 : null },
  };
  await chrome.storage.local.set({ [GH_SETTINGS_KEY]: next });
  return next;
}

// ─── Schedule ───

async function scheduleGithubSync() {
  await chrome.alarms.clear(GH_ALARM);
  const cfg = await ghSettings();
  if (!cfg.enabled || !cfg.repo || !cfg.token) return;
  const v = Math.max(1, Number(cfg.intervalValue) || 15);
  const minutes = cfg.intervalUnit === "days" ? v * 1440 : cfg.intervalUnit === "hours" ? v * 60 : v;
  chrome.alarms.create(GH_ALARM, { periodInMinutes: Math.max(1, minutes) });
}

async function autoGithubSync() {
  const cfg = await ghSettings();
  if (cfg.enabled && cfg.repo && cfg.token) githubSync("sync");
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === GH_ALARM) autoGithubSync();
});
chrome.runtime.onStartup.addListener(() => {
  scheduleGithubSync();
  autoGithubSync();
});
chrome.runtime.onInstalled.addListener(() => scheduleGithubSync());

// Deletes made here reach the other devices through the sync file.
function githubSyncNoteDeleted(uid) {
  syncStateReady.then(() => {
    syncState.deleted = syncMerge.mergeDeleted(syncState.deleted, { videos: { [uid]: Date.now() } });
    saveSyncState();
  });
}
function githubSyncNoteCleared() {
  syncStateReady.then(() => {
    syncState.deleted = syncMerge.mergeDeleted(syncState.deleted, { clearedAt: Date.now() });
    saveSyncState();
  });
}

async function handleGithubMessage(request) {
  try {
    switch (request.action) {
      case "GITHUB_SAVE_SETTINGS": {
        const before = await ghSettings();
        // Only these come from the page; the token comes from signing in.
        const allowed = ["enabled", "repo", "branch", "path", "intervalValue", "intervalUnit", "deviceName"];
        const cfg = { ...before };
        for (const k of allowed) if (request.settings && k in request.settings) cfg[k] = request.settings[k];
        await chrome.storage.local.set({ [GH_SETTINGS_KEY]: cfg });
        await scheduleGithubSync();
        const ready = cfg.repo && cfg.token;
        // Turning sync on runs it straight away.
        if (cfg.enabled && !before.enabled && ready) githubSync("sync");
        // A new name goes up now, so the other browsers' lists show it.
        else if (ready && cfg.deviceName !== before.deviceName) await githubSync("push");
        return { success: true };
      }
      case "GITHUB_LIST_DEVICES": {
        const cfg = ghCheckConfig(await ghFreshSettings());
        const { file } = await ghReadFile(cfg);
        const deviceList = ghDeviceList(file, (await ghDevice()).id);
        await setGhStatus({ deviceList });
        return { success: true, devices: deviceList };
      }
      case "GITHUB_DELETE_DEVICE": {
        const status = await githubSync("sync", () => githubDeleteDeviceOnce(String(request.id || ""), !!request.keepTime));
        if (status.lastError) return { success: false, error: status.lastError };
        return { success: true, status };
      }
      case "GITHUB_RENAME_DEVICE": {
        const name = String(request.name || "").trim().slice(0, 40);
        if (!name) return { success: false, error: "A browser needs a name" };
        const status = await githubSync("push", () => githubRenameDeviceOnce(String(request.id || ""), name));
        if (status.lastError) return { success: false, error: status.lastError };
        return { success: true, status };
      }
      case "GITHUB_USE_DEVICE": {
        const status = await githubSync("sync", () => githubUseDeviceOnce(String(request.id || "")));
        if (status.lastError) return { success: false, error: status.lastError };
        return { success: true, status };
      }
      case "GITHUB_GET_SETTINGS": {
        // No token goes back to a page: only who is signed in.
        const { token, auth, ...cfg } = await ghSettings();
        const d = await chrome.storage.local.get(GH_STATUS_KEY);
        const p = await ghPending();
        return {
          success: true,
          settings: { ...cfg, signedIn: !!token, login: auth?.login || "" },
          status: d[GH_STATUS_KEY] || {},
          pending: p && { userCode: p.userCode, url: p.url, error: p.error },
          app: { ready: !!GH_APP.clientId, installUrl: ghInstallUrl() },
        };
      }
      case "GITHUB_SIGN_IN":
        await setGhPending(null);
        return { success: true, ...(await ghAuthStart()) };
      case "GITHUB_SIGN_IN_CANCEL":
        await setGhPending(null);
        return { success: true };
      case "GITHUB_SIGN_OUT": {
        const cfg = await ghSettings();
        await chrome.storage.local.set({ [GH_SETTINGS_KEY]: { ...cfg, token: "", auth: null, enabled: false } });
        await scheduleGithubSync();
        return { success: true };
      }
      case "GITHUB_SYNC_NOW":
        return { success: true, status: await githubSync("sync") };
      case "GITHUB_PUSH_NOW":
        return { success: true, status: await githubSync("push") };
      case "GITHUB_TEST":
        return { success: true, message: await githubTest() };
      case "GITHUB_STATUS": {
        const d = await chrome.storage.local.get(GH_STATUS_KEY);
        return { success: true, status: d[GH_STATUS_KEY] || {} };
      }
      default:
        return { success: false, error: "Unknown GitHub action" };
    }
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}

// Backups carry the other devices' share of the history; restoring one puts
// it back, so this device's own time is still told apart from theirs.
async function githubSyncRemoteForBackup() {
  await syncStateReady;
  return Object.keys(syncState.remote || {}).length ? syncState.remote : undefined;
}
async function githubSyncAfterImport(remote) {
  await syncStateReady;
  syncState.remote = remote && typeof remote === "object" ? remote : {};
  await saveSyncState();
}
