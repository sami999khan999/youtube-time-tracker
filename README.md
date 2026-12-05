<div align="center">

<img src="icons/icon.svg" width="96" alt="">

# Stillwatch

**YouTube, without the noise.**

A Chrome extension that removes ads and Shorts, plays in the background with YouTube Music, skips sponsors, and keeps an honest, private record of your watch time. Plain JavaScript, no dependencies, Manifest V3.

![Chrome](https://img.shields.io/badge/Chrome-MV3-1a1b26?style=for-the-badge&logo=googlechrome&logoColor=6b8fe0&labelColor=292e42) ![JavaScript](https://img.shields.io/badge/JavaScript-no_dependencies-1a1b26?style=for-the-badge&logo=javascript&logoColor=e0af68&labelColor=292e42) ![IndexedDB](https://img.shields.io/badge/storage-IndexedDB-1a1b26?style=for-the-badge&labelColor=292e42) ![Version](https://img.shields.io/badge/version-1.1.0-1a1b26?style=for-the-badge&labelColor=292e42)

[**Features**](#features) &nbsp;·&nbsp; [**Screenshots**](#screenshots) &nbsp;·&nbsp; [**Getting started**](#getting-started) &nbsp;·&nbsp; [**Development**](#development)

</div>

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Features</h3>
<p align="center">Everything YouTube should have been.</p>

<table>
  <tr>
    <td width="33%" align="center" valign="top"><b>Background player</b><br><sub>Play from the toolbar and close it: the video keeps going, with a mini player on every screen.</sub></td>
    <td width="33%" align="center" valign="top"><b>YouTube Music</b><br><sub>Search songs, albums and playlists, or start a radio from any song.</sub></td>
    <td width="33%" align="center" valign="top"><b>No ads, no Shorts</b><br><sub>Video ads removed before the player sees them; Shorts gone from home, subscriptions and the sidebar.</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top"><b>Watch-time stats</b><br><sub>Real clock time, even with ten tabs open: trends, a heatmap, time per channel, break reminders.</sub></td>
    <td align="center" valign="top"><b>Skip and resume</b><br><sub>SponsorBlock skips with an undo, and every video picks up where you left it.</sub></td>
    <td align="center" valign="top"><b>Focus mode</b><br><sub>Only the video, on one key; every shortcut can be remapped.</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top"><b>Sync with GitHub</b><br><sub>History, playlists and settings shared between browsers through a private repo you own.</sub></td>
    <td align="center" valign="top"><b>Private by default</b><br><sub>No account, no server, no telemetry; your data in your browser's IndexedDB.</sub></td>
    <td align="center" valign="top"><b>Private lookups</b><br><sub>SponsorBlock gets four characters of a hash, never the video you watch.</sub></td>
  </tr>
</table>

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Screenshots</h3>
<p align="center">The popup, and the sidebar on YouTube (Alt + S).</p>

<table>
  <tr>
    <td width="33%" align="center"><img src="assets/screenshots/popup/player.webp" alt="The popup's player"><br><b>Player</b><br><sub>keeps playing when the popup closes</sub></td>
    <td width="33%" align="center"><img src="assets/screenshots/popup/music.webp" alt="YouTube Music in the popup"><br><b>Music</b><br><sub>songs, albums, playlists, radio</sub></td>
    <td width="33%" align="center"><img src="assets/screenshots/popup/analytics.webp" alt="Watch-time analytics"><br><b>Analytics</b><br><sub>trends, a heatmap, channels</sub></td>
  </tr>
</table>

<p align="center"><img src="assets/screenshots/panels.png" width="100%" alt="The sidebar on YouTube: history, analytics and channels"></p>

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Getting started</h3>
<p align="center">Nothing to build: <code>release/</code> is the finished extension.</p>

> [!NOTE]
> In <code>chrome://extensions</code> turn on Developer mode, click Load unpacked and pick the <code>release/</code> folder; it works in Chrome, Edge, Brave and Vivaldi. Coming from YouTube Time Tracker? Same extension, new name: everything carries over.

```sh
git clone https://github.com/sami999khan999/youtube-time-tracker.git
# then Load unpacked: youtube-time-tracker/release
# sync: Backup & Restore, GitHub Sync, sign in, pick a private repo
```

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Development</h3>
<p align="center">One build script concatenates the feature folders into Manifest V3 bundles.</p>

```sh
node build.js                  # src/ to release/, then reload in chrome://extensions
node tools/generate-icons.js   # icons/*.svg to PNGs
node tools/render-readme.js    # docs/readme/*.html to the promo images
```

```
src/shared/          state, theme tokens, IndexedDB, YouTube data
src/ad-blocker/      player-data pruning and ad-slot hiding
src/shorts-blocker/  feed cleanup and /shorts/ interception
src/stats-tracker/   tracking, sidebar, history, analytics
src/playback/        resume, most replayed, SponsorBlock, quality
src/remote-player/   the background player that outlives the popup
src/popup/           home, search, subscriptions, playlists, music
src/sync/            GitHub sync (your own GitHub App: docs/own-github-app.md)
```

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Stillwatch</h3>
<p align="center"><a href="#stillwatch">Back to top</a> &nbsp;·&nbsp; <a href="docs/own-github-app.md">Your own GitHub App</a></p>
<p align="center"><sub>An independent project, not affiliated with or endorsed by YouTube or Google.</sub></p>
<p align="center"><sub>Made by <a href="https://github.com/sami999khan999">sami999khan999</a></sub></p>
