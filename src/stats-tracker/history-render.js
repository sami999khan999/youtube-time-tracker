// === History View Rendering ===

function renderStats() {
    let displayWatchTime = 0;
    let displayVideos = [];
    let displayDuration = 0;
    
    const now = new Date();
    const today = getDayKey(now);
    const yesterday = getDayKey(new Date(now.getTime() - 86400000));
    
    if (selectedDayFilter === 'today') {
        const data = allHistory[today] || { watchTime: 0, activeTime: 0, videos: [], sessionStart: Date.now() };
        displayWatchTime = data.watchTime;
        displayVideos = data.videos;
        displayDuration = data.activeTime || 0;
    } else if (selectedDayFilter === 'yesterday') {
        const data = allHistory[yesterday] || { watchTime: 0, activeTime: 0, videos: [], sessionStart: 0 };
        displayWatchTime = data.watchTime;
        displayVideos = data.videos;
        displayDuration = data.activeTime || 0;
    } else if (selectedDayFilter.endsWith('days')) {
        // Range-based filtering: today, yesterday, 7days, 15days, 30days, etc.
        const daysToInclude = parseInt(selectedDayFilter);
        for (let i = 0; i < daysToInclude; i++) {
            const date = new Date(now.getTime() - i * 86400000);
            const key = getDayKey(date);
            const dayData = allHistory[key];
            if (dayData) {
                displayWatchTime += dayData.watchTime;
                displayVideos = displayVideos.concat(dayData.videos);
                displayDuration += (dayData.activeTime || 0);
            }
        }
    } else if (selectedDayFilter === 'all') {
        Object.values(allHistory).forEach(day => {
            displayWatchTime += day.watchTime;
            displayVideos = displayVideos.concat(day.videos);
            displayDuration += (day.activeTime || 0);
        });
    } else {
        const data = allHistory[selectedDayFilter] || { watchTime: 0, activeTime: 0, videos: [], sessionStart: 0 };
        displayWatchTime = data.watchTime;
        displayVideos = data.videos;
        displayDuration = data.activeTime || 0;
    }

    const getDisplayTitle = () => {
        if (selectedDayFilter === 'today') return 'Watch History (Today)';
        if (selectedDayFilter === 'yesterday') return 'Watch History (Yesterday)';
        if (selectedDayFilter.endsWith('days')) {
            const days = parseInt(selectedDayFilter);
            return `Watch History (Last ${days} Days)`;
        }
        if (selectedDayFilter === 'all') return 'Watch History (All Time)';
        
        const [y, m, d] = selectedDayFilter.split('-').map(Number);
        const date = new Date(y, m - 1, d);
        return `History for ${date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}`;
    };

    // --- Phase 1: Structural Rebuild (Full render if view/filter changed) ---
    if (activeView === 'history') {
        const titleEl = document.getElementById('history-title');
        if (titleEl) titleEl.textContent = getDisplayTitle();
        const durationEl = document.getElementById('session-duration');
        const watchTimeEl = document.getElementById('total-watch-time');
        const countEl = document.getElementById('videos-count');
        const listEl = document.getElementById('video-history-list');

        // Update basic counts
        if (durationEl) {
            if (selectedDayFilter === 'today') {
                durationEl.parentElement.style.display = 'flex';
                durationEl.textContent = formatTime(displayDuration);
            } else {
                durationEl.parentElement.style.display = 'none';
            }
        }
        if (watchTimeEl) watchTimeEl.textContent = formatTime(displayWatchTime);
        if (countEl) countEl.textContent = displayVideos.length;
        // The cards share one value size, set by the longest value shown
        // (dashboard.css), so a long time shrinks all three together.
        const dash = countEl?.closest('.stats-dashboard');
        if (dash) {
            const shown = [durationEl, watchTimeEl, countEl].filter((el) => el && el.parentElement.style.display !== 'none');
            dash.style.setProperty('--ytt-chars', Math.max(7, ...shown.map((el) => el.textContent.length)));
        }

        const needsFullRebuild = (activeView !== lastRenderedView || 
                                  selectedDayFilter !== lastRenderedFilter || 
                                  displayVideos.length !== lastVideoCount);

        if (needsFullRebuild && listEl) {
            lastRenderedView = activeView;
            lastRenderedFilter = selectedDayFilter;
            lastVideoCount = displayVideos.length;
            // The rebuild bakes in every deletion so far; start counting afresh.
            inPlaceRemovedUids.clear();

            // Apply the History search filter (matches video title or channel name)
            const q = historySearchQuery;
            const filteredVideos = q
                ? displayVideos.filter(v =>
                    (v.title || '').toLowerCase().includes(q) ||
                    (v.channelName || '').toLowerCase().includes(q))
                : displayVideos;

            if (filteredVideos.length === 0) {
                listEl.innerHTML = q
                    ? '<div style="text-align:center; padding: 40px; color:#666;">No videos match your search.</div>'
                    : '<div style="text-align:center; padding: 40px; color:#666;">No activity recorded for this period.</div>';
                fullSortedVideos = [];
                loadedVideoCount = 0;
            } else {
                fullSortedVideos = filteredVideos.slice().sort((a, b) => {
                    const aTime = a.lastStarted || a.lastUpdated || 0;
                    const bTime = b.lastStarted || b.lastUpdated || 0;
                    return bTime - aTime;
                });
                listEl.innerHTML = '';
                loadedVideoCount = 0;
                appendHistoryBatch();
            }
        }
    } else if (activeView === 'channel-distribution') {
        if (activeView !== lastRenderedView || selectedDayFilter !== lastRenderedFilter) {
            lastRenderedView = activeView;
            lastRenderedFilter = selectedDayFilter;
            renderChannelDistribution(getFilteredAnalyticsData());
        }
    } else if (activeView === 'channel-videos') {
        if (activeView !== lastRenderedView || selectedDayFilter !== lastRenderedFilter) {
            lastRenderedView = activeView;
            lastRenderedFilter = selectedDayFilter;
            renderChannelVideosView(selectedChannelForVideos);
        }
    } else {
        if (activeView !== lastRenderedView || selectedDayFilter !== lastRenderedFilter) {
            lastRenderedView = activeView;
            lastRenderedFilter = selectedDayFilter;
            renderAnalyticsView();
        }
    }

    // --- Phase 2: High-Frequency UI Synchronization (Runs every tick) ---
    if (activeView === 'history' || activeView === 'channel-videos') {
        const targetListId = activeView === 'history' ? 'video-history-list' : 'channel-videos-list';
        const targetList = document.getElementById(targetListId);
        
        if (targetList) {
            const targetVideos = activeView === 'history' ? 
                displayVideos : 
                displayVideos.filter(v => v.channelName === selectedChannelForVideos);

            // Determine which video should be at the top
            let topVideoUid = null;
            const localVideo = targetVideos.find(v => v.uid === currentUid);
            if (localVideo && localVideo.isPlaying) {
                topVideoUid = localVideo.uid;
            } else {
                const latestGlobal = [...targetVideos].sort((a, b) => {
                    const aTime = a.lastStarted || a.lastUpdated || 0;
                    const bTime = b.lastStarted || b.lastUpdated || 0;
                    return bTime - aTime;
                })[0];
                if (latestGlobal) topVideoUid = latestGlobal.uid;
            }

            targetVideos.forEach(videoData => {
                const item = targetList.querySelector(`.history-item[data-uid="${videoData.uid}"]`);
                if (item) {
                    const isActive = videoData.uid === currentUid;
                    item.classList.toggle('active-tab-video', isActive);
                    
                    if (videoData.uid === topVideoUid && item.previousElementSibling) {
                        targetList.prepend(item);
                    }

                    const timeEl = item.querySelector('.time-readout');
                    const percentEl = item.querySelector('.video-percent');
                    const progressBar = item.querySelector('.progress-bar-fill');
                    const percent = videoData.totalDuration > 0 ? Math.round((videoData.watchedDuration / videoData.totalDuration) * 100) : 0;
                    
                    const newTimeText = `${formatTime(Math.round(videoData.currentPosition || 0))} / ${formatTime(Math.round(videoData.totalDuration))}`;
                    if (timeEl && timeEl.textContent !== newTimeText) timeEl.textContent = newTimeText;

                    if (percentEl) {
                        const watchedTimeText = formatTime(Math.round(videoData.watchedDuration));
                        const watchedBadgeSpan = percentEl.closest('.watch-stats').querySelector('.watched-badge span');
                        if (watchedBadgeSpan && watchedBadgeSpan.textContent !== watchedTimeText) {
                            watchedBadgeSpan.textContent = watchedTimeText;
                        }

                        const percentText = `${percent}%`;
                        if (percentEl.textContent !== percentText) percentEl.textContent = percentText;
                    }

                    if (progressBar) {
                        const barPercent = videoData.totalDuration > 0 ? Math.min(100, ((videoData.currentPosition || 0) / videoData.totalDuration) * 100) : 0;
                        const newWidth = `${barPercent}%`;
                        if (progressBar.style.width !== newWidth) progressBar.style.width = newWidth;
                    }
                }
            });
        }
    } else if (activeView === 'channel-distribution') {
        const listEl = document.getElementById('full-channel-list');
        if (listEl) {
            const chanMap = {};
            displayVideos.forEach(v => {
                const c = v.channelName || 'Unknown Channel';
                chanMap[c] = (chanMap[c] || 0) + (v.watchedDuration || 0);
            });

            Object.entries(chanMap).forEach(([chanName, duration]) => {
                const card = listEl.querySelector(`.channel-card-detailed[data-channel="${chanName}"]`);
                if (card) {
                    const percent = displayWatchTime > 0 ? Math.round((duration / displayWatchTime) * 100) : 0;
                    
                    const timeSpan = card.querySelector('.channel-stats-row span:first-child');
                    if (timeSpan) {
                        const newTimeText = formatTime(Math.round(duration));
                        if (timeSpan.textContent !== newTimeText) timeSpan.textContent = newTimeText;
                    }

                    const percentEl = card.querySelector('.channel-percent-detailed');
                    if (percentEl) {
                        const newPercentText = `${percent}%`;
                        if (percentEl.textContent !== newPercentText) percentEl.textContent = newPercentText;
                    }

                    const progressBar = card.querySelector('.channel-progress-fill');
                    if (progressBar) {
                        const newWidth = `${percent}%`;
                        if (progressBar.style.width !== newWidth) progressBar.style.width = newWidth;
                    }
                }
            });
        }
    }
}
// Broken-image fallbacks. Inline onerror="" handlers are blocked by YouTube's
// CSP, so one capture-phase listener handles them (error events don't bubble).
document.addEventListener('error', (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || img.dataset.yttFallback) return;
    if (img.classList.contains('history-thumb')) {
        img.dataset.yttFallback = '1';
        img.src = 'https://www.gstatic.com/youtube/src/web/htdocs/img/favicon_144x144.png';
    } else if (img.classList.contains('channel-avatar-detailed')) {
        img.dataset.yttFallback = '1';
        img.style.display = 'none';
        if (img.nextElementSibling) img.nextElementSibling.style.display = 'flex';
    }
}, true);

function createVideoItemElement(v) {
    const li = document.createElement('li');
    const percent = v.totalDuration > 0 ? Math.round((v.watchedDuration / v.totalDuration) * 100) : 0;
    const isActive = v.uid === currentUid;
    
    li.className = `history-item ${isActive ? 'active-tab-video' : ''}`;
    li.dataset.videoId = v.id;
    li.dataset.uid = v.uid;
    li.dataset.time = Math.floor(v.currentPosition || 0);
    
    li.innerHTML = `
        <img class="history-thumb" src="${v.thumbnail}" alt="thumbnail">
        <div class="history-info">
            <div class="video-header-row">
                <div style="flex: 1; min-width: 0;">
                    <span class="video-title" title="${v.title}">${v.title}</span>
                    <span class="video-channel">${v.channelName || ''}</span>
                </div>
                <button class="delete-video-btn ytt-pl-row-btn" title="Save to playlist">${YTT_PL_ICON.add}</button>
                <button class="delete-video-btn" title="Remove from History">${icons.delete}</button>
            </div>
            <div class="video-meta">
                <span class="time-readout">${formatTime(Math.round(v.currentPosition || 0))} / ${formatTime(Math.round(v.totalDuration))}</span>
                <div class="watch-stats">
                    <div class="watched-badge">
                        <span>${formatTime(Math.round(v.watchedDuration))}</span>
                    </div>
                    <span class="video-percent">${percent}%</span>
                </div>
            </div>
            <div class="progress-bar-container">
                <div class="progress-bar-fill" style="width: ${v.totalDuration > 0 ? Math.min(100, ((v.currentPosition || 0) / v.totalDuration) * 100) : 0}%"></div>
            </div>
        </div>
    `;

    li.onclick = (e) => {
        e.stopPropagation();
        const vid = li.dataset.videoId;
        const t = li.dataset.time;
        if (vid && vid !== 'undefined') {
            // The extension popup plays it in its background player instead
            // of navigating (which would replace the popup itself).
            if (typeof window.yttOpenVideo === 'function') return window.yttOpenVideo(vid, Number(t) || 0);
            window.location.href = `https://www.youtube.com/watch?v=${vid}&t=${t}s`;
        }
    };

    li.querySelector('.ytt-pl-row-btn').onclick = (e) => {
        e.stopPropagation();
        yttOpenPlaylistPicker({ id: v.id, title: v.title, channel: v.channelName || '' });
    };

    const delBtn = li.querySelector('.delete-video-btn:not(.ytt-pl-row-btn)');
    if (delBtn) {
        delBtn.onclick = (e) => {
            e.stopPropagation();
            const uid = li.dataset.uid;
            const videoTitle = li.querySelector('.video-title').textContent;

            showConfirmModal({
                title: 'Remove from History?',
                message: `Are you sure you want to remove "${videoTitle}" from your watch history?`,
                confirmText: 'Remove',
                cancelText: 'Cancel',
                icon: '🗑️',
                onConfirm: () => {
                    deleteHistoryVideo(uid);
                    // Drop just this row instead of forcing a rebuild — a rebuild
                    // reloads the list from page 1 and loses the scroll position.
                    removeVideoItemElement(li);
                    renderStats();
                }
            });
        };
    }
    return li;
}

/**
 * Removes a single video row in place, keeping the list's scroll position and
 * its infinite-scroll bookkeeping intact. Shared by the History and
 * Channel Videos lists, which both render rows via createVideoItemElement.
 */
function removeVideoItemElement(li) {
    const listEl = li.parentElement;

    li.remove();
    forgetVideoFromLists(li.dataset.uid, true);

    if (listEl && !listEl.querySelector('.history-item')) {
        const emptyMessage = listEl.id === 'channel-videos-list'
            ? 'No videos found for this channel in the selected period.'
            : 'No activity recorded for this period.';
        listEl.innerHTML = `<div style="text-align:center; padding: 40px; color:#666;">${emptyMessage}</div>`;
    }
}

/**
 * Same as removeVideoItemElement but located by uid — used when another tab
 * deletes a video, where the row may not be rendered in this tab at all.
 */
function removeVideoItemByUid(uid) {
    if (!uid) return;
    const li = document.querySelector(`.history-item[data-uid="${uid}"]`);
    if (li) removeVideoItemElement(li);
    else forgetVideoFromLists(uid, false);
}

/**
 * Keeps the list bookkeeping in step with a video that is gone from the data.
 * Without the lastVideoCount adjustment the next render tick would see a
 * changed video count, rebuild the whole list and jump back to the top.
 */
function forgetVideoFromLists(uid, wasRendered) {
    if (!uid || inPlaceRemovedUids.has(uid)) return; // already accounted for
    inPlaceRemovedUids.add(uid);

    const idx = fullSortedVideos.findIndex(v => v.uid === uid);
    if (idx !== -1) {
        fullSortedVideos.splice(idx, 1);
        if (wasRendered && idx < loadedVideoCount) {
            loadedVideoCount = Math.max(0, loadedVideoCount - 1);
        }
    }

    if (lastVideoCount > 0) lastVideoCount--;
}

function appendHistoryBatch() {
    const listEl = document.getElementById('video-history-list');
    const loadingEl = document.getElementById('history-loading');
    if (!listEl || isInfiniteScrolling || loadedVideoCount >= fullSortedVideos.length) {
        if (loadingEl) loadingEl.style.display = 'none';
        return;
    }

    if (loadingEl) loadingEl.style.display = 'flex';
    isInfiniteScrolling = true;

    // Small delay to allow the spinner to show up (even though local render is fast)
    setTimeout(() => {
        const batch = fullSortedVideos.slice(loadedVideoCount, loadedVideoCount + Math.max(historyPageSize, firstBatchSize));
        firstBatchSize = 0;
        const fragment = document.createDocumentFragment();
        
        batch.forEach(v => {
            fragment.appendChild(createVideoItemElement(v));
        });

        listEl.appendChild(fragment);
        loadedVideoCount += batch.length;
        isInfiniteScrolling = false;
        
        // Hide loading indicator if no more videos
        if (loadedVideoCount >= fullSortedVideos.length && loadingEl) {
            loadingEl.style.display = 'none';
        }
    }, 100);
}
