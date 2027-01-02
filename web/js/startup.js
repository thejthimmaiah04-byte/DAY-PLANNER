/* ================= Calendar Sync ================= */
let calFetchedEvents = [];
let calDays = 7;
const calImported = new Set(safeJSON('arc.calImported', []));

const calOverlay  = document.getElementById('calOverlay');
const calSheet    = document.getElementById('calSheet');
const calClose    = document.getElementById('calCloseBtn');
const calFetchBtn = document.getElementById('calFetchBtn');
const calImportRow= document.getElementById('calImportRow');
const calImportBtn= document.getElementById('calImportBtn');
const calSelAllBtn= document.getElementById('calSelAllBtn');
const calEmailIn  = document.getElementById('calEmailInput');
const calList     = document.getElementById('calEventsList');

function openCalSheet() {
  calEmailIn.value = prefs.calendarEmail || '';
  calList.innerHTML = '';
  calImportRow.style.display = 'none';
  calFetchedEvents = [];
  calOverlay.classList.add('open');
  calSheet.classList.add('open');
}
function closeCalSheet() {
  calOverlay.classList.remove('open');
  calSheet.classList.remove('open');
}

calOverlay.addEventListener('click', closeCalSheet);
calClose.addEventListener('click', closeCalSheet);

document.querySelectorAll('.cal-days-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.cal-days-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    calDays = parseInt(btn.dataset.days);
  });
});

calFetchBtn.addEventListener('click', async () => {
  const email = calEmailIn.value.trim();
  if (!email) { calList.innerHTML = '<div class="cal-status">Enter a calendar email first.</div>'; return; }
  if (!SHEET_URL) { calList.innerHTML = '<div class="cal-status">Set up SHEET_URL first (see setup instructions).</div>'; return; }
  prefs.calendarEmail = email;
  savePrefs();
  calFetchBtn.disabled = true;
  calFetchBtn.textContent = 'Fetching…';
  calList.innerHTML = '<div class="cal-status">Loading events…</div>';
  calImportRow.style.display = 'none';
  try {
    const url = keyed(`${SHEET_URL}?action=calendar&email=${encodeURIComponent(email)}&days=${calDays}&t=${Date.now()}`);
    const res = await fetch(url);
    const d = await res.json();
    if (d.error) {
      const needsAccess = /not found|permission|does not have access|not.*shared|cannot access/i.test(d.error);
      calList.innerHTML = `<div class="cal-status" style="color:var(--terracotta)">${esc(d.error)}</div>` +
        (needsAccess ? `<button class="btn-primary" id="calRequestAccess" style="margin-top:12px;width:100%">📨 Send access request to ${esc(email)}</button>` : '');
      if (needsAccess) {
        document.getElementById('calRequestAccess').addEventListener('click', async () => {
          const btn = document.getElementById('calRequestAccess');
          btn.disabled = true; btn.textContent = 'Sending…';
          try {
            const r = await fetch(keyed(`${SHEET_URL}?action=requestAccess&email=${encodeURIComponent(email)}&t=${Date.now()}`));
            const rd = await r.json();
            if (rd.ok) {
              calList.innerHTML = `<div class="cal-status" style="color:#8BC99B">✓ Access request sent to ${esc(email)}.<br>Once they share their calendar with <strong>${esc(rd.scriptEmail||'your Apps Script account')}</strong>, sync will work automatically.</div>`;
            } else {
              btn.disabled = false; btn.textContent = '📨 Send access request';
              calList.insertAdjacentHTML('beforeend', `<div class="cal-status" style="color:var(--terracotta)">${esc(rd.error)}</div>`);
            }
          } catch(ex) {
            btn.disabled = false; btn.textContent = '📨 Send access request';
          }
        });
      }
      return;
    }
    calFetchedEvents = d.events || [];
    renderCalEvents();
  } catch (e) {
    calList.innerHTML = '<div class="cal-status" style="color:var(--terracotta)">Failed to fetch. Check your SHEET_URL and network.</div>';
  } finally {
    calFetchBtn.disabled = false;
    calFetchBtn.textContent = 'Fetch events';
  }
});

function renderCalEvents() {
  if (!calFetchedEvents.length) {
    calList.innerHTML = '<div class="cal-status">No upcoming events found.</div>';
    calImportRow.style.display = 'none';
    return;
  }
  let html = '';
  calFetchedEvents.forEach((ev, i) => {
    const already = calImported.has(ev.id);
    const start = new Date(ev.start);
    const end   = new Date(ev.end);
    const dateStr = start.toLocaleDateString('en-IN', { weekday:'short', month:'short', day:'numeric' });
    const timeStr = ev.allDay ? 'All day' : (
      start.toLocaleTimeString('en-IN', { hour:'2-digit', minute:'2-digit' }) +
      ' – ' + end.toLocaleTimeString('en-IN', { hour:'2-digit', minute:'2-digit' })
    );
    const desc = ev.description ? `<div class="cal-event-desc">${esc(ev.description.slice(0,120))}${ev.description.length>120?'…':''}</div>` : '';
    const loc  = ev.location ? `<span>📍 ${esc(ev.location)}</span>` : '';
    html += `<label class="cal-event-item">
      <input type="checkbox" data-idx="${i}"${already ? ' disabled' : ' checked'}>
      <div class="cal-event-body">
        <div class="cal-event-title">${esc(ev.title)}</div>
        <div class="cal-event-meta">${dateStr} · ${timeStr} ${loc}</div>
        ${already ? '<div class="cal-already">Already imported</div>' : desc}
      </div>
    </label>`;
  });
  calList.innerHTML = html;
  calImportRow.style.display = 'flex';
  updateImportBtn();
  calList.querySelectorAll('input[type=checkbox]').forEach(cb => cb.addEventListener('change', updateImportBtn));
}

function updateImportBtn() {
  const n = calList.querySelectorAll('input[type=checkbox]:not(:disabled):checked').length;
  calImportBtn.textContent = n ? `Import ${n} event${n>1?'s':''}` : 'Import selected';
  calImportBtn.disabled = n === 0;
}

calSelAllBtn.addEventListener('click', () => {
  const boxes = calList.querySelectorAll('input[type=checkbox]:not(:disabled)');
  const allChecked = [...boxes].every(b => b.checked);
  boxes.forEach(b => b.checked = !allChecked);
  updateImportBtn();
});

calImportBtn.addEventListener('click', () => {
  const newTasks = [];
  calList.querySelectorAll('input[type=checkbox]:not(:disabled):checked').forEach(cb => {
    const ev = calFetchedEvents[parseInt(cb.dataset.idx)];
    if (!ev) return;
    const start = new Date(ev.start);
    const dueDate = toDateStr(start);
    let timeVal = null;
    if (!ev.allDay) {
      const h = start.getHours(), m = start.getMinutes();
      timeVal = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    }
    const end = new Date(ev.end);
    const durMin = Math.round((end - start) / 60000);
    newTasks.push({
      id: uid(), title: ev.title, category: calImportCat, priority: 'MEDIUM',
      due: dueDate, fixedTime: timeVal, createdAt: Date.now(), completedAt: null, notifiedAt: null, nextSpawned: false, subs: [],
      estimate: (!ev.allDay && durMin > 0 && durMin < 480) ? durMin : 60,
      notes: [ev.description, ev.location ? `Location: ${ev.location}` : ''].filter(Boolean).join('\n').trim(),
      done: false, repeat: '', inProgress: false, meetingNote: '',
      calendarEventId: ev.id
    });
    calImported.add(ev.id);
  });
  if (!newTasks.length) return;
  tasks.push(...newTasks);
  localStorage.setItem('arc.calImported', JSON.stringify([...calImported]));
  save();
  render();
  closeCalSheet();
  showUndo(`${newTasks.length} calendar event${newTasks.length>1?'s':''} added`, null);
});

document.addEventListener('click', e => {
  if (e.target.id === 'calSyncBtn') openCalSheet();
});

/* ---- Evening wrap-up ---- */
function eveningWrap() {
  const now = new Date();
  if (alarmCfg('evening').on) return;                    // the evening brief already covers this
  if (now.getHours() !== 21 || now.getMinutes() > 15) return;
  if (localStorage.getItem('arc.wrapDone') === todayStr()) return;
  const incomplete = tasks.filter(t => t.due === todayStr() && !t.done && t.type !== 'Meeting');
  if (!incomplete.length) return;
  localStorage.setItem('arc.wrapDone', todayStr());
  arcModal({
    message: `Day wrap: ${incomplete.length} task${incomplete.length!==1?'s':''} unfinished today.\nRoll them all to tomorrow?`,
    buttons: [
      { label: 'Roll to tomorrow', type: 'primary', value: true },
      { label: 'Leave them', type: 'secondary', value: false }
    ]
  }).then(ok => {
    if (!ok) return;
    const tom = offsetDate(todayStr(), 1);
    incomplete.forEach(t => { t.due = tom; t.updatedAt = Date.now(); });
    save(); render();
    showUndo(`${incomplete.length} task${incomplete.length!==1?'s':''} moved to tomorrow`, null);
  });
}
setInterval(eveningWrap, 60000);
eveningWrap();

/* ---- Search input listeners ---- */
document.getElementById('searchInput').addEventListener('input', e => {
  const q = e.target.value.trim().toLowerCase();
  if (!q) { document.getElementById('searchResults').innerHTML = ''; return; }
  const hits = tasks.filter(t => t.title.toLowerCase().includes(q) || (t.notes||'').toLowerCase().includes(q)).slice(0,30);
  document.getElementById('searchResults').innerHTML = hits.length
    ? hits.map(t => taskRowHTML(t, t.time || '')).join('')
    : `<p style="color:var(--ivory-dim);text-align:center;padding:30px 0">No tasks match "${esc(e.target.value)}"</p>`;
  document.getElementById('searchResults').querySelectorAll('.task-row').forEach(row => {
    row.addEventListener('click', () => {
      const t = tasks.find(x => x.id === row.dataset.id);
      if (t) { closeSearch(); openEditor(t); }
    });
  });
});
document.getElementById('searchCancel').addEventListener('click', closeSearch);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSearch(); });

/* ---- Quick reschedule long-press ---- */
document.getElementById('view').addEventListener('pointerdown', e => {
  const row = e.target.closest('.task-row');
  if (!row || !row.dataset.id) return;
  qsLongTimer = setTimeout(() => {
    showQuickSched(row.dataset.id, e.clientY - 20, e.clientX - 80);
  }, 500);
});
document.getElementById('view').addEventListener('pointerup', () => { clearTimeout(qsLongTimer); if (qsTaskId) lastSwipeAt = Date.now(); });   // lifting the finger is not a tap on the card
document.getElementById('view').addEventListener('pointermove', () => clearTimeout(qsLongTimer));

document.getElementById('quickSched').addEventListener('click', e => {
  const btn = e.target.closest('[data-qs]');
  if (!btn || !qsTaskId) { hideQuickSched(); return; }
  const t = tasks.find(x => x.id === qsTaskId);
  if (!t) { hideQuickSched(); return; }
  const action = btn.dataset.qs;
  if (action === 'today') { t.due = todayStr(); t.updatedAt = Date.now(); save(); render(); }
  else if (action === 'tomorrow') { t.due = offsetDate(todayStr(), 1); t.updatedAt = Date.now(); save(); render(); }
  else if (action === 'nextweek') { t.due = offsetDate(todayStr(), 7); t.updatedAt = Date.now(); save(); render(); }
  else if (action === 'drop') {
    arcModal({ message: `Drop "${t.title}"? It will be deleted.`, buttons: [{label:'Cancel',type:'secondary',value:false},{label:'Drop it',type:'danger',value:true}] })
      .then(ok => { if(ok) { tasks = tasks.filter(x=>x.id!==t.id); save(); render(); } });
  }
  hideQuickSched();
});
document.addEventListener('pointerdown', e => {
  if (!e.target.closest('#quickSched')) hideQuickSched();
});

/* ---- Calendar category picker ---- */
let calImportCat = 'WORK';
document.getElementById('calCatRow').addEventListener('click', e => {
  const btn = e.target.closest('[data-cat]');
  if (!btn) return;
  document.querySelectorAll('#calCatRow .cal-days-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  calImportCat = btn.dataset.cat;
});

/* ---- Sheet URL input (in voice panel) ---- */
document.getElementById('sheetUrlInput').value = SHEET_URL;
document.getElementById('sheetUrlInput').addEventListener('change', e => {
  SHEET_URL = e.target.value.trim();
  localStorage.setItem('arc.sheetUrl', SHEET_URL);
});

/* ── Auto-update checker ─────────────────────────────────────────────────── */
(async function checkVersion() {
  if (isNative()) return;                                // the Android app has its own way, below
  try {
    const res = await fetch('version.json?t=' + Date.now());
    const { v } = await res.json();
    const stored = localStorage.getItem('arc.version');
    // Always store the new version first — so if user reloads, stored === v and banner won't reappear
    localStorage.setItem('arc.version', v);
    if (stored && stored !== v) {
      document.getElementById('updateBanner').classList.add('show');
    }
  } catch (e) { logErr(e); }
  setTimeout(checkVersion, 5 * 60 * 1000);
})();
/* ─────────────────────────────────────────────────────────────────────────── */

if (isNative()) {                                         // the app ships its own files; a cache would only go stale
  if (navigator.serviceWorker) navigator.serviceWorker.getRegistrations().then(l => l.forEach(r => r.unregister())).catch(() => {});
} else if ('serviceWorker' in navigator) {
  const hadWorker = !!navigator.serviceWorker.controller;   // the first install is not an update
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing;
      if (!sw) return;
      sw.addEventListener('statechange', () => {
        // Show update banner instead of forcing reload — avoids blank screen on SW activation
        if (sw.state === 'activated' && hadWorker) {
          document.getElementById('updateBanner').classList.add('show');
        }
      });
    });
  }).catch(()=>{});
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data?.type === 'SW_UPDATED' && hadWorker) document.getElementById('updateBanner').classList.add('show');
    if (e.data?.type === 'ALARM_OPEN') openAlarmFromNotification(e.data);
  });
}

/* ── Back-button / Hardware back (Android PWA) ───────────────────────────── */
(function initBackNav() {
  const ROOT = 'today';
  let backPressedOnce = false, backExitTimer = null;

  // Seed history so the very first popstate fires correctly
  history.replaceState({ screen: screen, layer: 0 }, '', location.href);

  if (!isNative()) history.pushState({ screen: ROOT, layer: 0 }, '', location.href);   // so the first Back on Today asks before leaving

  // Push a history entry whenever the screen changes
  function navPush(s) {
    history.pushState({ screen: s, layer: 1 }, '', location.href);
  }
  function navPushModal(name) {
    history.pushState({ modal: name, layer: 2 }, '', location.href);
  }

  // Intercept nav-bar clicks to push history
  const origNavClick = nav.onclick;
  nav.addEventListener('click', e => {
    const item = e.target.closest('.nav-item');
    if (item && item.dataset.s !== 'more' && item.dataset.s !== screen) navPush(item.dataset.s);
  }, true); // capture phase — runs before the existing handler

  // Intercept openEditor / openMeeting / openCalSheet / startBrief / openSearch
  // to push a modal history entry each time a sheet opens
  const _openEditor   = openEditor;
  window.openEditor = function(task) {
    navPushModal('editor'); _openEditor(task);
  };
  const _openMeeting  = openMeeting;
  window.openMeeting = function() {
    navPushModal('meeting'); _openMeeting();
  };
  const _openCalSheet = openCalSheet;
  window.openCalSheet = function() {
    navPushModal('calSheet'); _openCalSheet();
  };
  const _startBrief   = startBrief;
  window.startBrief = function(...a) {
    navPushModal('brief'); _startBrief(...a);
  };
  const _openSearch   = openSearch;
  window.openSearch = function() {
    navPushModal('search'); _openSearch();
  };

  // history.back() we trigger ourselves must not be mistaken for the user pressing Back
  function synthBack() { window._synthBack = true; setTimeout(() => { window._synthBack = false; }, 700); history.back(); }
  // When X/overlay closes a sheet manually, pop its history entry too
  function patchClose(closeFn, modalName) {
    return function(...args) {
      closeFn(...args);
      if (history.state && history.state.modal === modalName) synthBack();
    };
  }
  overlay.removeEventListener('click', closeEditor);
  const _closeEditor = closeEditor;
  window.closeEditor = patchClose(_closeEditor, 'editor');
  overlay.addEventListener('click', closeEditor);

  window.closeMeeting = patchClose(closeMeeting, 'meeting');
  window.closeCalSheet = patchClose(closeCalSheet, 'calSheet');
  window.closeSearch = patchClose(closeSearch, 'search');
  // Patch endBrief so closing the brief also pops its history entry
  const _endBrief = endBrief;
  window.endBrief = function() {
    _endBrief();
    if (history.state && history.state.modal === 'brief') synthBack();
  };

  // Central popstate handler
  window.addEventListener('popstate', async e => {
    if (isNative()) return;                   // the Android app calls arcBack() instead
    if (window._synthBack) { window._synthBack = false; return; }
    const s = e.state || { layer: 0 };
    if (alarmCurrent) {                       // hardware Back dismisses a ringing alarm
      closeAlarm();
      history.pushState({ screen: ROOT, layer: 0 }, '', location.href);
      return;
    }

    // ── Close open modals (highest layer first) ──────────────────────────
    if (document.getElementById('slides').classList.contains('open')) { closeSlides(true); return; }
    if (document.getElementById('noteCard').classList.contains('open')) { stopNotes(); history.pushState(s, '', location.href); return; }
    if (vcEl.classList.contains('open')) { closeVoice(true); return; }
    if (document.getElementById('searchOverlay').classList.contains('open')) {
      closeSearch(); return;
    }
    if (sheet.classList.contains('open')) {
      const titleEl = sheet.querySelector('#fTitle');
      const dirty   = titleEl && titleEl.value.trim().length > 0 && !editingId;
      if (dirty) {
        history.pushState({ modal: 'editor', layer: 2 }, '', location.href);
        const discard = await arcModal({
          message: 'You have an unsaved task. Discard it?',
          buttons: [
            { label: 'Keep editing', type: 'secondary', value: false },
            { label: 'Discard', type: 'danger', value: true }
          ]
        });
        if (!discard) return;
        history.back();
      }
      _closeEditor(); return;
    }
    if (document.getElementById('calSheet').classList.contains('open')) {
      closeCalSheet(); return;
    }
    if (document.getElementById('meeting').classList.contains('open')) {
      if (meetingBack()) navPushModal('meeting'); else closeMeeting();
      return;
    }
    if (briefEl.classList.contains('open')) {
      endBrief(); return;
    }

    // ── Screen navigation ────────────────────────────────────────────────
    if (s.layer === 1 && s.screen && s.screen !== screen) {
      screen = s.screen;
      syncNav();
      render();
      return;
    }

    // ── Back from another tab returns to Today first ─────────────────────
    if (screen !== ROOT) {
      screen = ROOT; syncNav(); render();
      return;
    }

    // ── At root (Today) — double-back to exit ────────────────────────────
    if (backPressedOnce) {
      // Second back within 2 s — let the browser/OS handle exit naturally
      history.back();
      return;
    }
    backPressedOnce = true;
    showUndo('Press back again to exit', null);
    clearTimeout(backExitTimer);
    backExitTimer = setTimeout(() => { backPressedOnce = false; }, 2000);
    // Re-push root so the next back triggers this handler again
    history.pushState({ screen: ROOT, layer: 0 }, '', location.href);
  });
})();


/* Android Back button (called by MainActivity). Closes whatever is on top, then goes to the previous
   page; on Today it asks once, and a second press within 2 seconds answers 'exit'. */
let backExitAt = 0;
function arcBack() {
  const open = id => { const el = document.getElementById(id); return !!el && el.classList.contains('open'); };
  if (open('arcModalBg')) {
    const b = arcModalBtns.querySelector('.secondary') || arcModalBtns.querySelector('.primary');   // never a red button
    if (b) b.click(); return 'ok';
  }
  if (alarmCurrent) { closeAlarm(); return 'ok'; }
  if (open('noteCard')) { stopNotes(); return 'ok'; }
  if (vcEl.classList.contains('open')) { closeVoice(); return 'ok'; }
  if (open('searchOverlay')) { closeSearch(); return 'ok'; }
  if (document.getElementById('quickSched').style.display === 'block' || document.getElementById('quickSched').style.display === 'flex') { hideQuickSched(); return 'ok'; }
  if (sheet.classList.contains('open')) {
    const t = sheet.querySelector('#fTitle');
    if (t && t.value.trim() && !editingId) {
      arcModal({ message: 'You have an unsaved task. Discard it?', buttons: [
        { label: 'Keep editing', type: 'secondary', value: false }, { label: 'Discard', type: 'danger', value: true }] })
        .then(yes => { if (yes) closeEditor(); });
      return 'ok';
    }
    const toMore = moreChild && sheet.contains(moreChild);
    moreChild = null;
    if (toMore) openMore(); else closeEditor();
    return 'ok';
  }
  if (open('calSheet')) { closeCalSheet(); return 'ok'; }
  if (open('meeting')) { if (!meetingBack()) closeMeeting(); return 'ok'; }
  if (briefEl.classList.contains('open')) { endBrief(); return 'ok'; }
  if (screen === 'research' && expandedProjectId) { expandedProjectId = null; render(); return 'ok'; }
  if (screen !== 'today') {
    screen = _lastRendered = backTrail.pop() || 'today';
    if (screen === 'today') backTrail = [];
    syncNav(); render(); window.scrollTo(0, 0);
    return 'ok';
  }
  if (Date.now() - backExitAt < 2000) { backExitAt = 0; return 'exit'; }
  backExitAt = Date.now();
  showUndo('Press back again to exit', null);
  return 'ok';
}

applyHours();
render();
cloudSync().finally(() => { if (plReady()) plAuto(); });
try {
  const q = new URLSearchParams(location.search);
  if (q.get('alarm')) {
    openAlarmFromNotification({ alarm: q.get('alarm'), taskId: q.get('tid'), time: q.get('t') || '' });
    history.replaceState(history.state, '', location.pathname);
  }
} catch (e) { logErr(e); }
try { scheduleNotifications(); } catch (e) { logErr(e); }
try { updateAppBadge(); } catch (e) { logErr(e); }

/* ---- Android app: new versions arrive by themselves (Update.java) ----
   Looked for at every start and when ARC comes back after an hour. Shown at once if nothing has been touched yet,
   otherwise as soon as ARC goes to the background, so it never interrupts anything. */
if (window.ArcUpdate) {
  const opened = Date.now(); let touched = false, waiting = false, checked = Date.now();
  const idle = () => !document.querySelector('#vc.open, #sheet.open, #brief.open, #meeting.open, #slides.open, #noteCard.open, #calSheet.open, #searchOverlay.open') && !alarmCurrent && !Dictate.active() && !arcModalBg.classList.contains('open');
  const show = () => { if (waiting && idle()) { waiting = false; localStorage.setItem('arc.updated', '1'); ArcUpdate.apply(); } };
  document.addEventListener('pointerdown', () => { touched = true; }, { capture: true, once: true });
  window.arcUpdateEvent = what => {
    if (what === 'ready') { waiting = true; if (document.hidden || (!touched && Date.now() - opened < 20000)) show(); }
    else if (what === 'apk' && localStorage.getItem('arc.apkAsked') !== todayStr()) {
      localStorage.setItem('arc.apkAsked', todayStr());
      showUndo('A bigger ARC update is ready. It needs the new APK.', null, 10000);
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) show();
    else if (Date.now() - checked > 3600000) { checked = Date.now(); ArcUpdate.check(); }
  });
  ArcUpdate.started();
  if (localStorage.getItem('arc.updated')) { localStorage.removeItem('arc.updated'); showUndo('ARC was updated', null); }
  ArcUpdate.check();
}
