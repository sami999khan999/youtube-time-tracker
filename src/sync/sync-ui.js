// === GitHub Sync: the settings card (Backup & Restore view) ===
// The background (src/sync/github-sync.js) does the work; this card edits its
// settings, runs "Sign in with GitHub" and shows how the last sync went. No
// token ever reaches the page; it only learns who is signed in.

// Icons in the sheet's style (24-unit grid, 2px stroke, round joins).
const ghSvg = (body) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ghIcons = {
  github: ghSvg(`<path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"></path>`),
  sync: ghSvg(`<polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>`),
  repo: ghSvg(`<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>`),
  monitor: ghSvg(`<rect x="2" y="3" width="20" height="14" rx="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line>`),
  clock: ghSvg(`<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>`),
  check: ghSvg(`<polyline points="20 6 9 17 4 12"></polyline>`),
  upload: ghSvg(`<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line>`),
  trash: ghSvg(`<polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>`),
  pencil: ghSvg(`<path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"></path>`),
  plus: ghSvg(`<line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line>`),
  copy: ghSvg(`<rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>`),
};
const ghSyncIcon = ghIcons.github;
const GH_UNITS = { minutes: "min", hours: "hr", days: "days" };

function githubSyncSectionHTML() {
  // Same anatomy as every other row in the sheet: icon, label, description,
  // then the control (beside it, or below it for a vertical row).
  const info = (icon, label, desc, descId = "") => `
      <div class="settings-item-info">
        <div class="label-with-icon">
          <span class="item-icon">${icon}</span>
          <span class="settings-item-label">${label}</span>
        </div>
        <span class="settings-item-desc"${descId ? ` id="${descId}"` : ""}>${desc}</span>
      </div>`;
  const field = (label, id, placeholder, wide = false, extra = "") => `
      <label class="gh-field${wide ? " gh-field-wide" : ""}">
        <span>${label}</span>
        <input type="text" id="${id}" class="settings-text-input" placeholder="${placeholder}" spellcheck="false" autocomplete="off"${extra}>
      </label>`;
  return `
    <div class="settings-section" id="gh-sync-section">
      <h4 class="section-title">GitHub Sync</h4>
      <div class="settings-card">
        <div class="settings-item">
          ${info(ghIcons.sync, "Sync Automatically", "Combine your history, playlists and settings across browsers")}
          <label class="toggle-switch"><input type="checkbox" id="gh-enabled"><span class="toggle-slider"></span></label>
        </div>

        <div class="settings-item" id="gh-account-row">
          ${info(ghIcons.github, "GitHub Account", "Not signed in", "gh-account-desc")}
          <div class="gh-row-action" id="gh-account-action"></div>
        </div>
        <div class="settings-item vertical" id="gh-code-row" hidden>
          <div class="gh-code-box">
            <span class="settings-item-desc">Enter this code on GitHub and approve. This page keeps waiting.</span>
            <code class="gh-code" id="gh-code"></code>
            <div class="gh-code-actions">
              <button id="gh-cancel" class="small-action-btn secondary">Cancel</button>
              <button id="gh-open" class="small-action-btn">${ghIcons.copy} Copy & open GitHub</button>
            </div>
          </div>
        </div>

        <div class="settings-item vertical">
          ${info(ghIcons.repo, "Repository", "A private repo that holds the sync file", "gh-repo-desc")}
          <div class="gh-fields">
            ${field("Owner / name", "gh-repo", "your-name/youtube-data", true)}
            ${field("Branch", "gh-branch", "main")}
            ${field("File", "gh-path", "ytt-sync.json")}
          </div>
        </div>

        <div class="settings-item vertical">
          ${info(ghIcons.monitor, "This Browser", "Pick one to carry on as it, or type a new name")}
          <div class="gh-combo" id="gh-device-combo">
            <input type="text" id="gh-device" class="settings-text-input" placeholder="Search or name this browser" maxlength="40" spellcheck="false" autocomplete="off"
              role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="gh-device-list">
            <svg class="gh-combo-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
            <div class="gh-combo-menu" id="gh-device-list" role="listbox"></div>
          </div>
        </div>

        <div class="settings-item vertical">
          ${info(ghIcons.clock, "Sync Every", "Also syncs when the browser starts")}
          <div class="settings-input-group side-by-side">
            <div class="interval-input-wrapper">
              <button class="interval-btn minus" id="gh-interval-minus">−</button>
              <input type="number" id="gh-interval-value" class="interval-value" value="15" min="1" style="width: 100%;">
              <button class="interval-btn plus" id="gh-interval-plus">+</button>
            </div>
            <div class="custom-dropdown tiny" id="gh-interval-unit-dropdown" data-value="minutes">
              <div class="dropdown-trigger">
                <span>min</span>
                <svg class="dropdown-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
              </div>
              <div class="dropdown-menu">
                ${Object.entries(GH_UNITS).map(([v, l]) => `<div class="dropdown-item" data-value="${v}">${l}</div>`).join("")}
              </div>
            </div>
          </div>
        </div>

        <div class="settings-item vertical">
          <div class="gh-status" id="gh-status" data-state="idle">
            <span class="gh-dot"></span>
            <span class="gh-status-text"><span class="gh-status-main"></span><span class="gh-status-sub"></span></span>
          </div>
          <div class="gh-actions">
            <button id="gh-test" class="small-action-btn secondary" title="Check the account and repo">${ghIcons.check} Test</button>
            <button id="gh-push" class="small-action-btn secondary" title="Upload this browser's data without taking in the others'">${ghIcons.upload} Back up</button>
            <button id="gh-sync" class="small-action-btn" title="Upload, and take in the other browsers' data">${ghIcons.sync} Sync now</button>
          </div>
        </div>
      </div>
    </div>`;
}

function ghSend(message) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (r) => {
        if (chrome.runtime.lastError) resolve({ success: false, error: chrome.runtime.lastError.message });
        else resolve(r || { success: false, error: "No answer from the extension" });
      });
    } catch (e) {
      resolve({ success: false, error: e.message });
    }
  });
}

function ghAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleString();
}

function bindGithubSyncUI() {
  const $ = (id) => document.getElementById(id);
  const section = $("gh-sync-section");
  if (!section) return;
  let note = null; // a one-off message (Test result) shown instead of the status

  let lastApp = null;
  const renderStatus = (status = {}) => {
    const box = $("gh-status");
    if (!box) return;
    ["gh-test", "gh-push", "gh-sync"].forEach((id) => $(id) && ($(id).disabled = !!status.running));
    let state = "idle";
    let main = "Not synced yet";
    let sub = "";
    if (status.running) [state, main] = ["running", "Syncing…"];
    else if (note) [state, main] = [note.error ? "error" : "ok", note.text];
    else if (status.lastError) [state, main, sub] = ["error", "Last sync failed", status.lastError];
    else if (status.lastSync) {
      [state, main] = ["ok", `Synced ${ghAgo(status.lastSync)}`];
      sub = status.devices?.length ? `Browsers: ${status.devices.join(", ")}` : "";
    }
    box.dataset.state = state;
    box.querySelector(".gh-status-main").textContent = main;
    box.querySelector(".gh-status-sub").textContent = sub;
    // Point at the install page only when the app is what's missing.
    const desc = $("gh-repo-desc");
    const err = note?.text || status.lastError || "";
    if (desc) {
      desc.textContent = "A private repo that holds the sync file";
      if (lastApp?.installUrl && /isn't installed|install the app/i.test(err)) {
        const a = document.createElement("a");
        a.href = lastApp.installUrl;
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = "Install the app on it";
        desc.append(". ", a);
      }
    }
  };

  const save = (settings) => ghSend({ action: "GITHUB_SAVE_SETTINGS", settings });

  // ─── Account: signed out / waiting for the code / signed in ───
  let pollTimer = null;
  const stopPoll = () => {
    clearInterval(pollTimer);
    pollTimer = null;
  };
  const renderAccount = (r) => {
    const action = $("gh-account-action");
    if (!action) return stopPoll();
    lastApp = r.app || null;
    const s = r.settings || {};
    const desc = $("gh-account-desc");
    const pending = !s.signedIn && r.pending?.userCode ? r.pending : null;
    $("gh-code-row").hidden = !pending;
    action.hidden = !!pending;

    if (s.signedIn) {
      stopPoll();
      desc.textContent = "Signed in as ";
      const who = document.createElement("span");
      who.className = "gh-login";
      who.textContent = s.login ? "@" + s.login : "GitHub";
      desc.append(who);
      action.innerHTML = `<button id="gh-signout" class="small-action-btn secondary">Sign out</button>`;
      $("gh-signout").onclick = async () => {
        await ghSend({ action: "GITHUB_SIGN_OUT" });
        refresh();
      };
      return;
    }
    if (pending) {
      desc.textContent = "Waiting for you to approve on GitHub…";
      $("gh-code").textContent = pending.userCode;
      $("gh-open").onclick = async () => {
        try {
          await navigator.clipboard.writeText(pending.userCode);
        } catch {}
        window.open(pending.url, "_blank", "noopener");
      };
      $("gh-cancel").onclick = async () => {
        await ghSend({ action: "GITHUB_SIGN_IN_CANCEL" });
        refresh();
      };
      if (!pollTimer) pollTimer = setInterval(refresh, 2000);
      return;
    }
    stopPoll();
    const ready = !r.app || r.app.ready;
    desc.textContent = r.pending?.error || (ready ? "Not signed in" : "Sign-in isn't set up in this build");
    action.innerHTML = `<button id="gh-signin" class="small-action-btn">${ghIcons.github} Sign in</button>`;
    $("gh-signin").disabled = !ready;
    $("gh-signin").onclick = async () => {
      $("gh-signin").disabled = true;
      const res = await ghSend({ action: "GITHUB_SIGN_IN" });
      if (!res.success) {
        $("gh-signin").disabled = false;
        desc.textContent = res.error;
        return;
      }
      refresh();
    };
  };

  const fill = (r) => {
    const s = r.settings;
    $("gh-enabled").checked = !!s.enabled;
    if (document.activeElement !== $("gh-repo")) $("gh-repo").value = s.repo || "";
    $("gh-branch").value = s.branch || "";
    $("gh-path").value = s.path || "";
    $("gh-interval-value").value = s.intervalValue || 15;
    const dd = $("gh-interval-unit-dropdown");
    dd.dataset.value = s.intervalUnit || "minutes";
    dd.querySelector(".dropdown-trigger span").textContent = GH_UNITS[dd.dataset.value] || "min";
    dd.querySelectorAll(".dropdown-item").forEach((i) => i.classList.toggle("active", i.dataset.value === dd.dataset.value));
  };

  let wasSignedIn = null;
  async function refresh() {
    if (!$("gh-sync-section")) return stopPoll();
    const r = await ghSend({ action: "GITHUB_GET_SETTINGS" });
    if (!r.success) return renderStatus({ lastError: r.error });
    // Fill the form once, and again when signing in fills the repo.
    if (wasSignedIn === null || wasSignedIn !== r.settings.signedIn) fill(r);
    wasSignedIn = r.settings.signedIn;
    device.update(r.settings, r.status?.deviceList);
    renderAccount(r);
    renderStatus(r.status);
  }
  const device = bindDevicePicker($, save, (status) => {
    if (status) renderStatus(status);
    if (!status?.running) refresh();
  });
  refresh();

  $("gh-enabled").addEventListener("change", (e) => save({ enabled: e.target.checked }));
  for (const [id, key] of [["gh-repo", "repo"], ["gh-branch", "branch"], ["gh-path", "path"]])
    $(id).addEventListener("change", (e) => save({ [key]: e.target.value.trim() }));

  const interval = $("gh-interval-value");
  const setInterval_ = (v) => {
    interval.value = Math.max(1, Math.min(999, parseInt(v, 10) || 1));
    save({ intervalValue: +interval.value });
  };
  $("gh-interval-minus").addEventListener("click", (e) => (e.stopPropagation(), setInterval_(+interval.value - 1)));
  $("gh-interval-plus").addEventListener("click", (e) => (e.stopPropagation(), setInterval_(+interval.value + 1)));
  interval.addEventListener("change", () => setInterval_(interval.value));
  $("gh-interval-unit-dropdown").addEventListener("change", (e) => save({ intervalUnit: e.detail.value }));

  const run = async (action) => {
    note = null;
    renderStatus({ running: true });
    const r = await ghSend({ action });
    if (!r.success) note = { text: r.error, error: true };
    else if (r.message) note = { text: r.message, error: /PUBLIC/.test(r.message) };
    const s = await ghSend({ action: "GITHUB_STATUS" });
    renderStatus(s.status || {});
    note = null;
  };
  $("gh-test").addEventListener("click", () => run("GITHUB_TEST"));
  $("gh-push").addEventListener("click", () => run("GITHUB_PUSH_NOW"));
  $("gh-sync").addEventListener("click", () => run("GITHUB_SYNC_NOW"));

  // Automatic syncs update the line too (the sheet can be re-rendered, so the
  // one listener calls whichever card is current).
  window.yttGhRenderStatus = (status) => {
    renderStatus(status);
    if (status.deviceList) device.update(null, status.deviceList);
  };
  if (!window.yttGhStatusListener) {
    window.yttGhStatusListener = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.ytt_github_sync_status) window.yttGhRenderStatus?.(changes.ytt_github_sync_status.newValue || {});
    });
  }
}

// "This Browser": a search box over the browsers in the sync file. Picking one
// carries on as it (the background keeps this browser's time so far under its
// old entry); a name that isn't there yet becomes this browser's name.
function bindDevicePicker($, save, done) {
  const input = $("gh-device");
  const combo = $("gh-device-combo");
  const menu = $("gh-device-list");
  const isOpen = () => combo.classList.contains("open");
  let name = ""; // this browser's saved name
  let signedIn = false;
  let list = [];
  let typed = false; // filter only once something was typed
  let options = [];
  let hi = 0;
  let busy = false;

  const optionHTML = (o, i) => {
    const sub = o.create ? "Name this browser" : o.current ? "This browser" : o.updatedAt ? `Synced ${ghAgo(o.updatedAt)}` : "";
    return `<div class="gh-combo-item${o.current ? " active" : ""}${o.create ? " create" : ""}${i === hi ? " hi" : ""}" role="option" data-i="${i}" aria-selected="${i === hi}">
        <span class="gh-combo-icon">${o.create ? ghIcons.plus : ghIcons.monitor}</span>
        <span class="gh-combo-text"><span class="gh-combo-name"></span><span class="gh-combo-sub">${sub}</span></span>
        <span class="gh-combo-acts">
          ${!o.create ? `<button type="button" class="gh-combo-act gh-combo-rename" title="Rename this browser" aria-label="Rename">${ghIcons.pencil}</button>` : ""}
          ${!o.current && !o.create ? `<button type="button" class="gh-combo-act gh-combo-del" title="Delete this browser from the sync file" aria-label="Delete">${ghIcons.trash}</button>` : ""}
          ${o.current ? `<span class="gh-combo-check">${ghIcons.check}</span>` : ""}
        </span>
      </div>`;
  };

  // Lists the matches (all of them until something is typed), then
  // "Create" when no browser has exactly that name.
  const render = () => {
    const q = input.value.trim();
    const lc = q.toLowerCase();
    options = typed && q ? list.filter((d) => d.name.toLowerCase().includes(lc)) : [...list];
    if (q && !list.some((d) => d.name.toLowerCase() === lc)) options.push({ create: true, name: q });
    if (hi >= options.length) hi = 0;
    menu.innerHTML = options.length
      ? options.map(optionHTML).join("")
      : `<div class="gh-combo-empty">${signedIn ? "No browsers in the sync file yet" : "Sign in to see your other browsers"}</div>`;
    // Names come from the sync file: set as text, never as HTML.
    menu.querySelectorAll(".gh-combo-item").forEach((el) => {
      const o = options[+el.dataset.i];
      el.querySelector(".gh-combo-name").textContent = o.create ? `Create \u201c${o.name}\u201d` : o.name;
    });
    menu.querySelector(".hi")?.scrollIntoView({ block: "nearest" });
  };

  const open = () => {
    if (busy || isOpen()) return;
    typed = false;
    hi = Math.max(0, list.findIndex((d) => d.current));
    combo.classList.add("open");
    input.setAttribute("aria-expanded", "true");
    render();
    input.select();
    if (signedIn)
      ghSend({ action: "GITHUB_LIST_DEVICES" }).then((r) => {
        if (!r.success) return;
        list = r.devices || [];
        if (isOpen()) render();
      });
  };
  const close = (reset = true) => {
    combo.classList.remove("open");
    input.setAttribute("aria-expanded", "false");
    if (reset) input.value = name;
  };

  const choose = async (o) => {
    close(false);
    input.blur();
    if (!o || o.current) return void (input.value = name);
    busy = input.disabled = true;
    input.value = o.name;
    if (o.create) {
      await save({ deviceName: o.name });
      name = o.name;
      busy = input.disabled = false;
      return done();
    }
    done({ running: true });
    const r = await ghSend({ action: "GITHUB_USE_DEVICE", id: o.id });
    busy = input.disabled = false;
    if (r.success) name = o.name;
    input.value = name;
    done(r.success ? r.status : { lastError: r.error });
  };

  input.addEventListener("focus", open);
  input.addEventListener("click", open);
  input.addEventListener("blur", () => close());
  input.addEventListener("input", () => {
    if (!isOpen()) open();
    typed = true;
    hi = 0;
    render();
    // Highlight the exact match, else "Create".
    const lc = input.value.trim().toLowerCase();
    const exact = options.findIndex((o) => !o.create && o.name.toLowerCase() === lc);
    const create = options.findIndex((o) => o.create);
    hi = exact >= 0 ? exact : Math.max(0, create);
    render();
  });
  input.addEventListener("keydown", (e) => {
    e.stopPropagation(); // keep YouTube's shortcuts out of the typing
    if (!isOpen()) return;
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && options.length) {
      e.preventDefault();
      hi = (hi + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
      render();
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(options[hi]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
      input.blur();
    }
  });
  // Keep focus in the box while clicking an option or the chevron.
  combo.addEventListener("mousedown", (e) => e.target !== input && e.preventDefault());
  combo.addEventListener("click", (e) => e.stopPropagation());
  menu.addEventListener("click", (e) => {
    const el = e.target.closest(".gh-combo-item");
    if (!el) return;
    if (e.target.closest(".gh-combo-del")) remove(options[+el.dataset.i]);
    else if (e.target.closest(".gh-combo-rename")) rename(options[+el.dataset.i]);
    else choose(options[+el.dataset.i]);
  });

  const remove = async (o) => {
    close();
    input.blur();
    const how = await ghDeleteDeviceDialog(o.name);
    if (!how) return;
    busy = input.disabled = true;
    done({ running: true });
    const r = await ghSend({ action: "GITHUB_DELETE_DEVICE", id: o.id, keepTime: how === "keep" });
    busy = input.disabled = false;
    if (r.success) list = list.filter((d) => d.id !== o.id);
    done(r.success ? r.status : { lastError: r.error });
  };
  const rename = (o) => {
    close();
    input.blur();
    yttPromptModal({
      title: o.current ? "Rename this browser" : `Rename \u201c${o.name}\u201d`,
      value: o.name,
      placeholder: "e.g. Laptop",
      onConfirm: async (v) => {
        v = v.slice(0, 40);
        if (v === o.name) return;
        busy = input.disabled = true;
        done({ running: true });
        const r = await ghSend({ action: "GITHUB_RENAME_DEVICE", id: o.id, name: v });
        busy = input.disabled = false;
        if (r.success) {
          list = list.map((d) => (d.id === o.id ? { ...d, name: v } : d));
          if (o.current) name = v;
        }
        input.value = name;
        done(r.success ? r.status : { lastError: r.error });
      },
    });
  };
  combo.querySelector(".gh-combo-chevron").addEventListener("click", () => (isOpen() ? input.blur() : input.focus()));

  return {
    update(settings, deviceList) {
      if (settings) {
        name = settings.deviceName || "";
        signedIn = !!settings.signedIn;
        if (document.activeElement !== input && !busy) input.value = name;
      }
      if (deviceList) {
        list = deviceList;
        // Renamed from another browser: the list has the new name first.
        const me = list.find((d) => d.current);
        if (me && !busy && document.activeElement !== input) input.value = name = me.name;
      }
      if (isOpen()) render();
    },
  };
}

// Deleting a browser from the sync file: keep its watch time (it becomes this
// browser's) or delete that too. Resolves "keep", "all" or null (cancelled).
function ghDeleteDeviceDialog(name) {
  return new Promise((resolve) => {
    if (document.getElementById("gh-delete-modal")) return resolve(null);
    const overlay = document.createElement("div");
    overlay.id = "gh-delete-modal";
    overlay.className = "stats-modal-overlay gh-delete-modal";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "gh-delete-title");
    overlay.innerHTML = `
      <div class="stats-modal">
        <span class="stats-modal-icon">${ghIcons.trash}</span>
        <h2 id="gh-delete-title" class="stats-modal-title"></h2>
        <p class="stats-modal-message">Take it out of the sync file. If it still syncs, it will add itself back.</p>
        <div class="gh-delete-actions">
          <button class="gh-delete-choice" data-how="keep">
            <span class="gh-delete-choice-title">Keep its watch time</span>
            <span class="gh-delete-choice-desc">Its history moves to this browser, so your totals stay the same</span>
          </button>
          <button class="gh-delete-choice danger" data-how="all">
            <span class="gh-delete-choice-title">Delete its watch time too</span>
            <span class="gh-delete-choice-desc">Its history is removed from every browser. This can't be undone</span>
          </button>
          <button class="modal-btn secondary" data-how="">Cancel</button>
        </div>
      </div>`;
    overlay.querySelector(".stats-modal-title").textContent = `Delete \u201c${name}\u201d?`;
    document.body.appendChild(overlay);
    if (typeof lockPageScroll === "function") lockPageScroll("gh-delete-modal");
    requestAnimationFrame(() => {
      overlay.classList.add("visible");
      if (typeof isolateModal === "function") isolateModal(overlay);
    });
    const buttons = [...overlay.querySelectorAll("button")];
    setTimeout(() => buttons[buttons.length - 1].focus(), 100);

    const finish = (how) => {
      overlay.classList.remove("visible");
      if (typeof unlockPageScroll === "function") unlockPageScroll("gh-delete-modal");
      if (typeof restoreIsolation === "function") restoreIsolation();
      setTimeout(() => overlay.remove(), 300);
      resolve(how || null);
    };
    overlay.addEventListener("click", (e) => {
      e.stopPropagation();
      const b = e.target.closest("button");
      if (b) finish(b.dataset.how);
      else if (e.target === overlay) finish(null);
    });
    overlay.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") return finish(null);
      if (e.key !== "Tab") return;
      const i = buttons.indexOf(document.activeElement);
      const next = (i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next].focus();
      e.preventDefault();
    });
  });
}
