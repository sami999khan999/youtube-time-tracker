# Using your own GitHub App

For your own build. Sign-in uses a GitHub App that can only read and write the contents of the repos you install it on. To register your own at <https://github.com/settings/apps/new>:

- tick **Enable Device Flow**
- untick **Webhook → Active**
- untick **Expire user authorization tokens**
- set **Repository permissions → Contents** to **Read and write**

Install it on the sync repo only, then put its Client ID and slug in `GH_APP` in [`src/sync/github-sync.js`](../src/sync/github-sync.js).
