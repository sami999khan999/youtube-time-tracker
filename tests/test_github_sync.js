// GitHub sync: node tests/test_github_sync.js
// Unit checks for the merge rules, then two simulated browsers running the
// real src/sync code against an in-memory fake of the GitHub contents API.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const m = require("../src/sync/sync-merge.js");

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const video = (day, id, secs, extra = {}) => ({ uid: `${day}_${id}`, id, title: id, channelName: "ch", watchedDuration: secs, lastUpdated: 1000, ...extra });
const total = (h) => Object.values(h).reduce((s, d) => s + d.watchTime, 0);

// ─── Merge rules ───
{
  const a = { "2026-11-01": { watchTime: 10, activeTime: 20, videos: [video("2026-11-01", "x", 10)] } };
  const b = { "2026-11-01": { watchTime: 5, activeTime: 6, videos: [video("2026-11-01", "x", 3), video("2026-11-01", "y", 2)] }, "2026-11-02": { watchTime: 4, activeTime: 4, videos: [video("2026-11-02", "z", 4)] } };
  const sum = m.addHistory(a, b);
  assert.strictEqual(sum["2026-11-01"].watchTime, 15);
  assert.strictEqual(sum["2026-11-01"].videos.find((v) => v.id === "x").watchedDuration, 13);
  assert.strictEqual(total(sum), 19);
  // Subtracting gives back exactly the first side.
  assert.strictEqual(m.stable(m.subtractHistory(sum, b)), m.stable(a));
  assert.deepStrictEqual(a["2026-11-01"].watchTime, 10, "inputs are not changed");

  // Tombstones: a deleted video goes, unless it was watched again later.
  const h = { "2026-11-01": { watchTime: 15, activeTime: 1, videos: [video("2026-11-01", "x", 10, { lastUpdated: 50 }), video("2026-11-01", "y", 5, { lastUpdated: 500 })] } };
  m.applyTombstones(h, { videos: { "2026-11-01_x": 100, "2026-11-01_y": 100 } }, dayKey);
  assert.deepStrictEqual(h["2026-11-01"].videos.map((v) => v.id), ["y"]);
  assert.strictEqual(h["2026-11-01"].watchTime, 5);

  // Settings: changed on one side takes that side; on both, this device wins.
  const r = m.mergeSettings({ a: 1, b: 2, c: 9 }, { a: 1, b: 5, c: 8 }, { a: 1, b: 2, c: 3 });
  assert.deepStrictEqual(r.result, { a: 1, b: 5, c: 9 });
  assert.deepStrictEqual(r.applyLocally, { b: 5 });

  // Playlists: newer wins; new on either side kept; known-but-missing = deleted.
  const pl = (id, updated) => ({ id, name: id, updated, videos: [] });
  const p = m.mergePlaylists(
    { order: ["p1", "p2", "p4"], lists: { p1: pl("p1", 5), p2: pl("p2", 1), p4: pl("p4", 1) } },
    { order: ["p1", "p3"], lists: { p1: { ...pl("p1", 9), name: "newer" }, p3: pl("p3", 1) } },
    ["p1", "p2"],
  );
  assert.deepStrictEqual(Object.keys(p.lists).sort(), ["p1", "p3", "p4"]);
  assert.strictEqual(p.lists.p1.name, "newer");
}

// ─── Two browsers, one fake repo ───
const repo = { sha: null, text: null, commits: 0, writeHook: null };
const oauth = { polls: 0 };
async function fakeFetch(url, opts = {}) {
  const u = new URL(url);
  if (u.host === "github.com") {
    const body = JSON.parse(opts.body || "{}");
    const ok = (b) => ({ ok: true, status: 200, json: async () => b });
    if (u.pathname === "/login/device/code") return ok({ device_code: "DEV", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", interval: 0, expires_in: 900 });
    if (u.pathname === "/login/oauth/access_token" && body.device_code === "DEV")
      return ok(oauth.polls++ < 1 ? { error: "authorization_pending" } : { access_token: "user-token", expires_in: 28800, refresh_token: "R1" });
  }
  if (u.pathname === "/user") return { ok: true, status: 200, json: async () => ({ login: "me" }) };
  const json = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body), clone() { return this; } });
  if (u.pathname === "/repos/me/data") return json(200, { full_name: "me/data", private: true, size: repo.sha ? 1 : 0 });
  if (u.pathname === "/repos/me/data/contents/ytt-sync.json") {
    if (opts.method === "PUT") {
      const body = JSON.parse(opts.body);
      if (repo.writeHook) await repo.writeHook();
      if ((body.sha || null) !== repo.sha) return json(409, { message: "is at x but expected y" });
      repo.text = Buffer.from(body.content, "base64").toString("utf8");
      repo.sha = "sha" + ++repo.commits;
      return json(200, {});
    }
    if (!repo.sha) return json(404, { message: "Not Found" });
    return json(200, { sha: repo.sha, encoding: "base64", content: Buffer.from(repo.text).toString("base64") });
  }
  return json(404, { message: "Not Found" });
}

function makeBrowser(name, history) {
  const store = {
    ytt_history: history,
    ytt_github_sync_settings: { enabled: true, repo: "me/data", token: "t", deviceName: name },
    ytt_keybind_settings: { navPlayer: "Alt+P" },
  };
  const get = async (keys) => {
    const list = keys == null ? Object.keys(store) : [].concat(keys);
    const out = {};
    for (const k of list) if (store[k] !== undefined) out[k] = JSON.parse(JSON.stringify(store[k]));
    return out;
  };
  const chrome = {
    storage: {
      local: { get, set: async (o) => Object.assign(store, JSON.parse(JSON.stringify(o))) },
      session: (() => {
        const ss = {};
        return {
          get: async (k) => (ss[k] !== undefined ? { [k]: ss[k] } : {}),
          set: async (o) => Object.assign(ss, o),
          remove: async (k) => delete ss[k],
        };
      })(),
    },
    alarms: { clear: async () => {}, create() {}, onAlarm: { addListener() {} } },
    runtime: { onStartup: { addListener() {} }, onInstalled: { addListener() {} } },
  };
  const ctx = vm.createContext({ chrome, fetch: fakeFetch, setTimeout: (f) => setTimeout(f, 0), crypto: require("crypto").webcrypto, atob, btoa, TextEncoder, TextDecoder, console, URL, Date, JSON, Math, Promise });
  const stubs = `
    let allHistory = chrome.storage.local.get("ytt_history").then(d => allHistory = d.ytt_history || {});
    const loadPromise = allHistory;
    let retentionSettings = { duration: -1 };
    const getDayKey = ${dayKey.toString()};
    const cleanupOldHistory = (h) => h;
    const broadcastHistoryToTabs = () => {};
    const loadPlaylists = async () => (await chrome.storage.local.get("ytt_playlists")).ytt_playlists || { order: [], lists: {} };
    const changePlaylists = async (fn) => { const db = await loadPlaylists(); await fn(db); await chrome.storage.local.set({ ytt_playlists: db }); };
  `;
  const src = ["src/sync/sync-merge.js", "src/sync/github-sync.js"].map((f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8")).join("\n");
  vm.runInContext(stubs + src, ctx);
  return {
    store,
    run: (code) => vm.runInContext(code, ctx),
    sync: (mode = "sync") => vm.runInContext(`githubSync(${JSON.stringify(mode)})`, ctx),
    history: () => vm.runInContext("allHistory", ctx),
    watch: (day, id, secs) =>
      vm.runInContext(
        `(() => { const d = allHistory[${JSON.stringify(day)}] || (allHistory[${JSON.stringify(day)}] = { watchTime: 0, activeTime: 0, videos: [] });
          let v = d.videos.find(v => v.uid === ${JSON.stringify(day + "_" + id)});
          if (!v) d.videos.push(v = { uid: ${JSON.stringify(day + "_" + id)}, id: ${JSON.stringify(id)}, title: "t", channelName: "c", watchedDuration: 0, lastUpdated: Date.now() });
          v.watchedDuration += ${secs}; v.lastUpdated = Date.now(); d.watchTime += ${secs}; d.activeTime += ${secs}; })()`,
        ctx,
      ),
  };
}

(async () => {
  const D = "2026-11-30";
  const A = makeBrowser("Laptop", { [D]: { watchTime: 100, activeTime: 100, videos: [video(D, "aaa", 100)] } });
  const B = makeBrowser("Desktop", { [D]: { watchTime: 40, activeTime: 40, videos: [video(D, "bbb", 30), video(D, "aaa", 10)] } });

  let s = await A.sync();
  assert.strictEqual(s.lastError, null, s.lastError);
  s = await B.sync();
  assert.strictEqual(s.lastError, null, s.lastError);
  await A.sync();
  assert.strictEqual(total(A.history()), 140, "A sees both");
  assert.strictEqual(total(B.history()), 140, "B sees both");
  assert.strictEqual(A.history()[D].videos.find((v) => v.id === "aaa").watchedDuration, 110);

  // Syncing again and again doesn't grow anything, and doesn't commit.
  const commits = repo.commits;
  for (let i = 0; i < 3; i++) {
    await A.sync();
    await B.sync();
  }
  assert.strictEqual(total(A.history()), 140);
  assert.strictEqual(total(B.history()), 140);
  assert.strictEqual(repo.commits, commits, "no commits when nothing changed");

  // New watching on each side arrives on the other once.
  A.watch(D, "ccc", 5);
  B.watch(D, "aaa", 7);
  await A.sync();
  await B.sync();
  await A.sync();
  assert.strictEqual(total(A.history()), 152);
  assert.strictEqual(total(B.history()), 152);
  assert.strictEqual(B.history()[D].videos.find((v) => v.id === "aaa").watchedDuration, 117);

  // The file keeps each browser's own time apart.
  const file = JSON.parse(repo.text);
  const own = Object.values(file.devices).map((d) => [d.name, total(d.history)]).sort();
  assert.deepStrictEqual(own, [["Desktop", 47], ["Laptop", 105]]);

  // Delete a video on B (as handleDeleteVideo does): gone on A too, totals right.
  B.run(`(() => { const d = allHistory["${D}"]; const i = d.videos.findIndex(v => v.id === "aaa"); d.watchTime -= d.videos[i].watchedDuration; d.videos.splice(i, 1); githubSyncNoteDeleted("${D}_aaa"); })()`);
  await new Promise((r) => setTimeout(r, 10));
  await B.sync();
  await A.sync();
  await B.sync();
  assert.strictEqual(total(A.history()), 35, "152 - 117");
  assert.strictEqual(total(B.history()), 35);
  assert.ok(!A.history()[D].videos.some((v) => v.id === "aaa"));

  // Settings changed on one side reach the other.
  A.store.ytt_keybind_settings = { navPlayer: "Alt+K" };
  await A.sync();
  await B.sync();
  assert.strictEqual(B.store.ytt_keybind_settings.navPlayer, "Alt+K");

  // "Back up now" uploads without changing anything here.
  B.watch(D, "ddd", 3);
  const beforeA = total(A.history());
  await B.sync("push");
  assert.strictEqual(total(A.history()), beforeA);
  await A.sync();
  assert.strictEqual(total(A.history()), 38);

  // Someone else writes first: retried, nothing lost or doubled.
  A.watch(D, "eee", 2);
  let once = true;
  repo.writeHook = async () => {
    if (!once) return;
    once = false;
    repo.writeHook = null;
    await B.sync();
  };
  B.watch(D, "fff", 1);
  s = await A.sync();
  assert.strictEqual(s.lastError, null, s.lastError);
  await B.sync();
  await A.sync();
  assert.strictEqual(total(A.history()), 41);
  assert.strictEqual(total(B.history()), 41);

  // The token is never handed to the page.
  const r = await A.run(`handleGithubMessage({ action: "GITHUB_GET_SETTINGS" })`);
  assert.strictEqual(r.settings.token, undefined);
  assert.strictEqual(r.settings.signedIn, true);
  assert.ok(!JSON.stringify(r).includes('"t"'), "no token in the reply");

  // Sign in with GitHub: code shown, approval awaited, signed in, sync on.
  const C = makeBrowser("Tablet", {});
  delete C.store.ytt_github_sync_settings;
  C.run(`GH_APP.clientId = "Iv1.test"`);
  const start = await C.run(`handleGithubMessage({ action: "GITHUB_SIGN_IN" })`);
  assert.strictEqual(start.userCode, "ABCD-1234");
  for (let i = 0; i < 100 && !C.store.ytt_github_sync_settings?.token; i++) await new Promise((r) => setTimeout(r, 20));
  const cs = C.store.ytt_github_sync_settings;
  assert.strictEqual(cs.token, "user-token");
  assert.strictEqual(cs.auth.login, "me");
  assert.strictEqual(cs.repo, "me/youtube-data", "repo filled in from the account");
  assert.strictEqual(cs.enabled, true);
  const view = await C.run(`handleGithubMessage({ action: "GITHUB_GET_SETTINGS" })`);
  assert.strictEqual(view.settings.login, "me");
  assert.ok(!JSON.stringify(view).includes("user-token") && !JSON.stringify(view).includes("R1"), "no token or refresh token in the reply");
  // The page can't set a token.
  await C.run(`handleGithubMessage({ action: "GITHUB_SAVE_SETTINGS", settings: { token: "evil", repo: "me/data" } })`);
  assert.strictEqual(C.store.ytt_github_sync_settings.token, "user-token");
  await C.run(`handleGithubMessage({ action: "GITHUB_SIGN_OUT" })`);
  assert.strictEqual(C.store.ytt_github_sync_settings.token, "");

  // "This Browser" picker: the list, and carrying on as another browser.
  {
    const before = total(A.history());
    const byName = (n) => Object.values(JSON.parse(repo.text).devices).find((d) => d.name === n);
    const laptopOwn = total(byName("Laptop").history);
    // A reinstalled Laptop with a little new time: it carries on as Laptop.
    const N = makeBrowser("This browser", { [D]: { watchTime: 5, activeTime: 5, videos: [video(D, "new", 5)] } });
    await N.sync();
    const list = JSON.parse(JSON.stringify(await N.run(`handleGithubMessage({ action: "GITHUB_LIST_DEVICES" })`)));
    assert.ok(list.success, list.error);
    assert.deepStrictEqual(list.devices.map((d) => d.name).sort(), ["Desktop", "Laptop", "This browser"]);
    assert.strictEqual(list.devices[0].current, true, "this browser first");
    const laptop = list.devices.find((d) => d.name === "Laptop");
    const r = await N.run(`handleGithubMessage({ action: "GITHUB_USE_DEVICE", id: ${JSON.stringify(laptop.id)} })`);
    assert.ok(r.success, r.error);
    assert.strictEqual(N.store.ytt_sync_device.id, laptop.id);
    assert.strictEqual(N.store.ytt_github_sync_settings.deviceName, "Laptop");
    assert.strictEqual(total(N.history()), before + 5, "nothing lost or doubled");
    const f = JSON.parse(repo.text);
    assert.strictEqual(total(f.devices[laptop.id].history), laptopOwn, "Laptop's time is now this browser's own");
    assert.strictEqual(total(byName("This browser").history), 5, "the old entry keeps its time");
    await B.sync();
    assert.strictEqual(total(B.history()), before + 5);

    // An empty new browser that picks Desktop leaves no empty entry behind.
    const E = makeBrowser("Spare", {});
    await E.sync();
    const desk = (await E.run(`handleGithubMessage({ action: "GITHUB_LIST_DEVICES" })`)).devices.find((d) => d.name === "Desktop");
    const count = Object.keys(JSON.parse(repo.text).devices).length;
    assert.ok((await E.run(`handleGithubMessage({ action: "GITHUB_USE_DEVICE", id: ${JSON.stringify(desk.id)} })`)).success);
    assert.strictEqual(Object.keys(JSON.parse(repo.text).devices).length, count - 1);
    assert.ok(!Object.values(JSON.parse(repo.text).devices).some((d) => d.name === "Spare"));
    assert.strictEqual(total(E.history()), before + 5);

    // Typing a new name renames this browser in the file.
    await E.run(`handleGithubMessage({ action: "GITHUB_SAVE_SETTINGS", settings: { deviceName: "Work PC" } })`);
    assert.strictEqual(JSON.parse(repo.text).devices[desk.id].name, "Work PC");
  }

  // Deleting a browser from the file.
  {
    const devs = () => JSON.parse(repo.text).devices;
    const idOf = (n) => Object.keys(devs()).find((id) => devs()[id].name === n);
    const X = makeBrowser("Phone", { [D]: { watchTime: 9, activeTime: 9, videos: [video(D, "ph", 9)] } });
    await X.sync();
    const all = total(X.history());
    await B.sync();
    assert.strictEqual(total(B.history()), all);
    const bOwn = total(devs()[B.store.ytt_sync_device.id]?.history || {});

    // Can't delete itself.
    const self = await X.run(`handleGithubMessage({ action: "GITHUB_DELETE_DEVICE", id: ${JSON.stringify(idOf("Phone"))} })`);
    assert.ok(!self.success);

    // Keep its time: gone from the file, totals unchanged, it moved to B.
    const phone = idOf("Phone");
    const k = await B.run(`handleGithubMessage({ action: "GITHUB_DELETE_DEVICE", id: ${JSON.stringify(phone)}, keepTime: true })`);
    assert.ok(k.success, k.error);
    assert.ok(!devs()[phone]);
    assert.strictEqual(total(B.history()), all);
    const bEntry = devs()[B.store.ytt_sync_device.id];
    assert.strictEqual(total(bEntry.history), bOwn + 9, "its time is now B's own");
    await A.sync();
    assert.strictEqual(total(A.history()), all);

    // Delete its time too: gone from every browser.
    const ts = idOf("This browser");
    const gone = total(devs()[ts].history);
    const d = await B.run(`handleGithubMessage({ action: "GITHUB_DELETE_DEVICE", id: ${JSON.stringify(ts)} })`);
    assert.ok(d.success, d.error);
    assert.ok(!devs()[ts]);
    assert.strictEqual(total(B.history()), all - gone);
    await A.sync();
    assert.strictEqual(total(A.history()), all - gone);
    await B.sync();
    assert.strictEqual(total(B.history()), all - gone, "stays gone");
  }

  // Renaming browsers: this one, or another (which takes the name when it syncs).
  {
    const devs = () => JSON.parse(repo.text).devices;
    const idOf = (n) => Object.keys(devs()).find((id) => devs()[id].name === n);
    await A.sync();
    await B.sync();
    const aName = A.store.ytt_github_sync_settings.deviceName;
    const bName = B.store.ytt_github_sync_settings.deviceName;
    const aId = idOf(aName);
    const bId = idOf(bName);
    const all = total(A.history());

    // Another browser: changed in the file, and it keeps the new name.
    const r = await B.run(`handleGithubMessage({ action: "GITHUB_RENAME_DEVICE", id: ${JSON.stringify(aId)}, name: "Old Laptop" })`);
    assert.ok(r.success, r.error);
    assert.strictEqual(devs()[aId].name, "Old Laptop");
    await A.sync();
    assert.strictEqual(A.store.ytt_github_sync_settings.deviceName, "Old Laptop", "A takes the new name");
    assert.strictEqual(devs()[aId].name, "Old Laptop", "and doesn't push its old one back");
    assert.strictEqual(total(A.history()), all);

    // This browser.
    const s = await B.run(`handleGithubMessage({ action: "GITHUB_RENAME_DEVICE", id: ${JSON.stringify(bId)}, name: "Main PC" })`);
    assert.ok(s.success, s.error);
    assert.strictEqual(B.store.ytt_github_sync_settings.deviceName, "Main PC");
    assert.strictEqual(devs()[bId].name, "Main PC");

    // Renamed in both places: the browser's own new name wins.
    await B.run(`handleGithubMessage({ action: "GITHUB_RENAME_DEVICE", id: ${JSON.stringify(aId)}, name: "From B" })`);
    await A.run(`handleGithubMessage({ action: "GITHUB_SAVE_SETTINGS", settings: { deviceName: "From A" } })`);
    assert.strictEqual(devs()[aId].name, "From A");
    await A.sync();
    assert.strictEqual(A.store.ytt_github_sync_settings.deviceName, "From A");

    const empty = await B.run(`handleGithubMessage({ action: "GITHUB_RENAME_DEVICE", id: ${JSON.stringify(aId)}, name: "  " })`);
    assert.ok(!empty.success);
  }

  console.log("GitHub sync tests passed");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
