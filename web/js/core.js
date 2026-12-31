'use strict';

/* ================= Data ================= */
const CATEGORIES = [
  { id: 'WORK',     label: 'Work',          color: 'var(--c-work)' },
  { id: 'VISION',   label: '2-Year Vision', color: 'var(--c-vision)' },
  { id: 'SKILL',    label: 'Skill Building',color: 'var(--c-skill)' },
  { id: 'PERSONAL', label: 'Personal',      color: 'var(--c-personal)' },
];
const PRIORITIES = [
  { id: 'URGENT', label: 'Urgent', weight: 4, color: 'var(--terracotta)' },
  { id: 'HIGH',   label: 'High',   weight: 3, color: 'var(--amber)' },
  { id: 'MEDIUM', label: 'Medium', weight: 2, color: 'var(--ivory-dim)' },
  { id: 'LOW',    label: 'Low',    weight: 1, color: 'var(--ivory-faint)' },
];
const REPEATS = [
  { id: '',        label: 'Never' },
  { id: 'DAILY',   label: 'Daily' },
  { id: 'WEEKLY',  label: 'Weekly' },
  { id: 'MONTHLY', label: 'Monthly' },
  { id: 'YEARLY',  label: 'Yearly' },
];
const cat = id => CATEGORIES.find(c => c.id === id) || CATEGORIES[0];
const pri = id => PRIORITIES.find(p => p.id === id) || PRIORITIES[2];

/* Problem log: errors are kept (last 40) instead of vanishing. Shown under More when there are any. */
function logErr(e) {
  try {
    const list = JSON.parse(localStorage.getItem('arc.errors') || '[]'), msg = String((e && (e.stack || e.message)) || e).slice(0, 300);
    const last = list[list.length - 1];
    if (last && last.m === msg) { last.n = (last.n || 1) + 1; last.t = Date.now(); } else list.push({ t: Date.now(), m: msg });
    localStorage.setItem('arc.errors', JSON.stringify(list.slice(-40)));
  } catch { /* the log itself must never break the app */ }
}
window.addEventListener('unhandledrejection', ev => logErr(ev.reason));

// Notification helper — Android PWA forbids new Notification(); must use SW registration
function showNotif(title, options) {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then(reg => reg.showNotification(title, options || {}))
      .catch(() => { try { new Notification(title, options); } catch (e) { logErr(e); } });
  } else {
    try { new Notification(title, options); } catch (e) { logErr(e); }
  }
}

// Safe localStorage JSON reader — corrupt data returns the fallback instead of crashing the app
function safeJSON(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
  catch(e) {                                             // unreadable: keep a copy for recovery instead of deleting it
    logErr(e);
    try { localStorage.setItem(key + '.damaged', localStorage.getItem(key)); } catch {}
    return fallback;
  }
}

// Global error handler — catches crashes before render() and shows a message instead of blank screen
window.onerror = (msg, src, line, col, err) => {
  logErr(err || msg);
  const view = document.getElementById('view');
  if (view && !view.dataset.hasContent) {
    view.innerHTML = `<div style="padding:20px 16px">
      <div style="font-size:15px;font-weight:700;color:var(--gold);margin-bottom:10px">Something went wrong on startup</div>
      <pre style="font-size:11px;color:var(--ivory-faint);white-space:pre-wrap;word-break:break-all">${String(err?.stack||msg)}</pre>
      <button onclick="if(confirm('Erase everything ARC has stored on this device? Changes that were not backed up are lost.')){localStorage.clear();location.reload()}" style="margin-top:12px;padding:8px 16px;background:var(--terracotta);color: var(--on-gold);border:none;border-radius:8px;font-weight:600;cursor:pointer">Clear data &amp; restart</button>
      <button onclick="location.reload(true)" style="margin-top:8px;margin-left:8px;padding:8px 16px;background:var(--gold);color:var(--on-gold);border:none;border-radius:8px;font-weight:600;cursor:pointer">Reload</button>
    </div>`;
  }
};

/* One web app link for everything. The first ARC backup link is retired: whatever came from it is set
   aside (More → Bring back old tasks), never deleted, and nothing is read from or sent to it again. */
(function useOneLink() {
  const get = k => localStorage.getItem(k), planner = get('arc.plannerUrl');
  if ((get('arc.sheetUrl') || '').includes('/AKfycbx-cJEh9Hd8')) {
    const keep = ['meridian.tasks', 'meridian.vision', 'arc.research', 'arc.archive', 'arc.feedback'];
    const old = {}; keep.forEach(k => { if (get(k)) old[k] = get(k); });
    if (!get('arc.old')) { try { localStorage.setItem('arc.old', JSON.stringify(old)); } catch (e) { logErr(e); return; } }
    [...keep, 'arc.deleted', 'arc.stamps', 'arc.dirty', 'arc.cloudLast', 'arc.planner.base', 'arc.sheetUrl'].forEach(k => localStorage.removeItem(k));
  }
  if (planner) { localStorage.setItem('arc.sheetUrl', planner); localStorage.removeItem('arc.plannerUrl'); }
  if (!get('arc.sheetUrl') && window.ARC_LINK) localStorage.setItem('arc.sheetUrl', window.ARC_LINK);   // built into the Android app
})();

let tasks = safeJSON('meridian.tasks', []);

// Prune completed repeating tasks older than 90 days into arc.archive to cap storage growth
function pruneOldCompletedRepeats() {
  const cutoff = toDateStr(new Date(Date.now() - 90 * 86400000));
  const archive = safeJSON('arc.archive', []);
  const pruned = tasks.filter(t => !t.planner && t.done && t.repeat && t.due && t.due < cutoff)   // sheet rows are never cleaned up: that would delete them in the sheet;
  if (!pruned.length) return;
  tasks = tasks.filter(t => t.planner || !(t.done && t.repeat && t.due && t.due < cutoff));
  try { localStorage.setItem('arc.archive', JSON.stringify(unionById(archive, pruned))); } catch (e) { logErr(e); }
}
pruneOldCompletedRepeats();

// ── Google Sheets sync ──────────────────────────────────────────────────────
// Migrate hardcoded URL to localStorage on first run, then read from localStorage
// so it can be changed via settings without a code push
let SHEET_URL = localStorage.getItem('arc.sheetUrl') || '';
/* One private key (also the Google Tasks key) is sent with every request to the user's Apps Script. */
const plUrl = () => SHEET_URL;               // one link does everything
const sheetKey = () => localStorage.getItem('arc.gtToken') || '';
const keyed = url => { const k = sheetKey(); return k ? url + (url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(k) : url; };

/* ---- Sync status: a failure stays visible until that sync works again ---- */
let _syncStatusTimer = null;
const syncErrors = { cloud: '', planner: '' };
function setSyncStatus(s, src = 'cloud', why = '') {
  if (s === 'error') syncErrors[src] = why || 'Sync failed';
  if (s === 'ok') syncErrors[src] = '';
  const bad = syncErrors.cloud || syncErrors.planner;
  const show = s === 'syncing' ? 'syncing' : bad ? 'error' : s;
  const dot = document.getElementById('syncDot');
  if (dot) {
    dot.className = 'sync-dot ' + show;
    dot.title = show === 'syncing' ? 'Syncing' : bad || 'Everything is saved';
    dot.setAttribute('aria-label', dot.title);
  }
  clearTimeout(_syncStatusTimer);
  if (show === 'ok') _syncStatusTimer = setTimeout(() => setSyncStatus('idle', src), 3000);
}

/* ---- Local storage that says so when it is full ---- */
function storeLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch (e) {
    logErr(e);
    setTimeout(() => showUndo('This phone is out of storage for ARC. Back up now, then clear old tasks.', null), 0);
    return false;
  }
}

/* ---- Change tracking ----
   Every save compares tasks with the last saved state. Whatever changed is time-stamped here, in one
   place, and whatever disappeared is remembered as deleted, so other devices get both. */
let delMap = safeJSON('arc.deleted', {}), stamps = safeJSON('arc.stamps', {});
const taskKey = t => JSON.stringify(Object.assign({}, t, { updatedAt: 0, notifiedAt: 0 }));
const snapTasks = () => new Map(tasks.map(t => [t.id, { k: taskKey(t), pl: !!t.planner }]));
let taskSnap = snapTasks();
function trackTaskChanges() {
  const now = Date.now(), next = new Map(); let changed = false;
  for (const t of tasks) {
    const k = taskKey(t), old = taskSnap.get(t.id);
    if (!old || old.k !== k) {
      t.updatedAt = Math.max(now, (delMap[t.id] || 0) + 1);
      delete delMap[t.id];
      if (!t.planner) changed = true;
    }
    next.set(t.id, { k, pl: !!t.planner });
  }
  for (const [id, o] of taskSnap) if (!next.has(id) && !o.pl) { delMap[id] = now; changed = true; }
  taskSnap = next;
  storeLocal('arc.deleted', delMap);
  return changed;
}

/* ---- Cloud copy (ARC sheet) ----
   One cycle: read the cloud, merge, then write if this device has something new. Several quick
   changes become one upload, and nothing is marked saved until the script confirms it. */
let cloudDirty = localStorage.getItem('arc.dirty') === '1', cloudRev = 0, cloudBusy = false, cloudAgain = false, cloudTimer = null;
function cloudMark(part) {
  if (part) { stamps[part] = Date.now(); storeLocal('arc.stamps', stamps); }
  cloudDirty = true; cloudRev++;
  try { localStorage.setItem('arc.dirty', '1'); } catch (e) { logErr(e); }
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(cloudSync, 2500);
}
function mergeTasks(local, remote, deleted = {}) {
  const map = new Map();
  for (const t of remote) map.set(t.id, t);
  for (const t of local) {
    const r = map.get(t.id);
    if (!r || (t.updatedAt || 0) >= (r.updatedAt || 0)) map.set(t.id, t);
  }
  return [...map.values()].filter(t => !(deleted[t.id] >= (t.updatedAt || 0)));
}
function unionById(a, b) { return [...new Map([...(a || []), ...(b || [])].map(x => [x.id, x])).values()]; }
async function cloudFetch(url, opt, ms = 45000) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, Object.assign({ signal: ctl.signal }, opt)), text = await res.text();
    let d; try { d = JSON.parse(text); } catch { throw new Error('The backup script reported an error. Check it in Apps Script.'); }
    if (d && d.error === 'key') throw new Error(sheetKey() ? 'The private key was not accepted.' : 'Backup needs your private key. Add it in More.');
    if (!d || d.error || d.ok === false) throw new Error((d && d.error) || 'The backup script did not answer.');
    return d;
  } finally { clearTimeout(tm); }
}
function applyCloud(d) {
  const remote = Array.isArray(d.tasks) ? d.tasks : [], meta = d.meta || {}, before = JSON.stringify([tasks, vision, research, feedbackEntries]);
  const rs = meta.stamps || {}, old = Date.now() - 120 * 86400000;
  for (const [id, ts] of Object.entries(meta.deleted || {})) delMap[id] = Math.max(delMap[id] || 0, ts);
  for (const id of Object.keys(delMap)) if (delMap[id] < old) delete delMap[id];
  const mine = tasks.filter(t => !t.planner), sheetOnes = tasks.filter(t => t.planner);
  tasks = mergeTasks(mine, remote, delMap).concat(sheetOnes);
  // Newest wins for everything that is one document
  const newer = (k, has) => (rs[k] || 0) > (stamps[k] || 0) || (!rs[k] && !stamps[k] && has);
  if (newer('vision', d.vision && Object.keys(d.vision).length)) { vision = Object.assign({ statement: '', target: '', milestones: [] }, d.vision); storeLocal('meridian.vision', vision); }
  if (newer('research', Array.isArray(d.research) && d.research.length) && Array.isArray(d.research)) { research = d.research; storeLocal('arc.research', research); }
  if (Array.isArray(meta.feedback) && newer('feedback', meta.feedback.length)) { feedbackEntries = meta.feedback; storeLocal('arc.feedback', feedbackEntries); }
  const rp = meta.prefs || d.prefs;
  if (rp && newer('prefs', true)) { Object.assign(prefs, rp); storeLocal('meridian.prefs', prefs); applyHours(); }
  for (const k of Object.keys(rs)) stamps[k] = Math.max(stamps[k] || 0, rs[k]);
  storeLocal('arc.archive', unionById(meta.archive || d.archive, safeJSON('arc.archive', [])));
  const mineRp = safeJSON('arc.reports', {}), theirs = meta.reports || {};       // meeting report texts: newest of each report
  for (const k of Object.keys(theirs)) if (!mineRp[k] || (theirs[k].at || 0) > (mineRp[k].at || 0)) mineRp[k] = theirs[k];
  if (Object.keys(mineRp).some(k => !theirs[k] || (mineRp[k].at || 0) > (theirs[k].at || 0))) cloudDirty = true;
  storeLocal('arc.reports', mineRp);
  pruneOldCompletedRepeats();
  taskSnap = snapTasks();
  storeLocal('meridian.tasks', tasks); storeLocal('arc.deleted', delMap); storeLocal('arc.stamps', stamps);
  // Something here that the cloud lacks (for example after an earlier failed upload)?
  const rm = new Map(remote.map(t => [t.id, t.updatedAt || 0])), now = tasks.filter(t => !t.planner);
  if (now.length !== remote.length || now.some(t => rm.get(t.id) !== (t.updatedAt || 0))) cloudDirty = true;
  if (JSON.stringify([tasks, vision, research, feedbackEntries]) !== before) {
    scheduleNotifications(); updateAppBadge(); queueNativeAlarms(); renderSoftly();
  }
}
/* Redraw after a background sync, but never while the user is typing on the screen */
function renderSoftly() {
  const a = document.activeElement;
  if (!(a && a.closest && a.closest('#view') && /INPUT|TEXTAREA/.test(a.tagName))) render();
}
async function cloudSync() {
  if (!SHEET_URL || !sheetKey()) return;
  if (cloudBusy) { cloudAgain = true; return; }
  cloudBusy = true; clearTimeout(cloudTimer);
  setSyncStatus('syncing');
  try {
    const d = await cloudFetch(keyed(SHEET_URL + (SHEET_URL.includes('?') ? '&' : '?') + 't=' + Date.now()));
    if (!Array.isArray(d.tasks)) throw new Error('The backup link did not return ARC data.');
    applyCloud(d);
    if (cloudDirty) {
      const rev = cloudRev, own = tasks.filter(t => !t.planner);     // PLANNER sheet tasks live in their own sheet
      const body = { token: sheetKey(), tasks: own, vision, research, meta: { prefs, archive: safeJSON('arc.archive', []), feedback: feedbackEntries, reports: safeJSON('arc.reports', {}),
        deleted: delMap, stamps, syncedAt: new Date().toISOString() } };
      if (!(d.v >= 2) && [own, research, body.meta].some(x => JSON.stringify(x).length > 49000))
        throw new Error('The backup is full. Put the new Code.gs in your ARC sheet to remove the limit.');
      const r = await cloudFetch(SHEET_URL, { method: 'POST', body: JSON.stringify(body) });
      if (!r.ok) throw new Error('The backup was not confirmed.');
      if (rev === cloudRev) { cloudDirty = false; localStorage.removeItem('arc.dirty'); }
    }
    localStorage.setItem('arc.cloudLast', String(Date.now()));
    setSyncStatus('ok');
  } catch (e) {
    const off = e.name === 'AbortError' || e instanceof TypeError;
    if (!off) logErr(e);
    setSyncStatus('error', 'cloud', off ? 'Could not reach the backup. It will retry.' : e.message);
  } finally {
    cloudBusy = false;
    if (cloudAgain) { cloudAgain = false; clearTimeout(cloudTimer); cloudTimer = setTimeout(cloudSync, 1500); }
  }
}
const pushToSheet = cloudMark;
const cloudPoll = () => { if (!document.hidden && (cloudDirty || Date.now() - Number(localStorage.getItem('arc.cloudLast') || 0) > 300000)) cloudSync(); };
setInterval(cloudPoll, 180000);
window.addEventListener('online', cloudPoll);
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (cloudDirty) cloudSync(); } else cloudPoll(); });
function cloudText() {
  if (!SHEET_URL || !sheetKey()) return 'Not connected yet';
  if (syncErrors.cloud) return syncErrors.cloud;
  const at = Number(localStorage.getItem('arc.cloudLast') || 0);
  if (!at) return 'Not backed up yet';
  const d = new Date(at), same = toDateStr(d) === todayStr();
  return (cloudDirty ? 'Changes waiting · last ' : 'Saved ') + (same ? '' : fmtDate(toDateStr(d), { month: 'short', day: 'numeric' }) + ', ') + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
// ────────────────────────────────────────────────────────────────────────────

const save = () => { const mine = trackTaskChanges(); storeLocal('meridian.tasks', tasks); if (mine) cloudMark(); scheduleNotifications(); updateAppBadge(); if (typeof queueNativeAlarms === 'function') queueNativeAlarms(); if (typeof queuePlanner === 'function') queuePlanner(); };

let vision = Object.assign({ statement: '', target: '', milestones: [] }, safeJSON('meridian.vision', {}));
const saveVision = () => { storeLocal('meridian.vision', vision); cloudMark('vision'); };

let research = safeJSON('arc.research', []);
const saveResearch = () => { storeLocal('arc.research', research); cloudMark('research'); scheduleNotifications(); };

let feedbackEntries = safeJSON('arc.feedback', []);
const saveFeedback = () => { storeLocal('arc.feedback', feedbackEntries); cloudMark('feedback'); };
let expandedProjectId = null;
let expandedRpTaskId = null;
let meetingMode = 'work';
let meetingFeedbackId = null;

const milestoneProgress = ms => {
  const linked = tasks.filter(t => t.milestoneId === ms.id);
  if (!linked.length) return ms.done ? 1 : 0;
  return linked.filter(t => t.done).length / linked.length;
};

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2);

/* ================= Date helpers ================= */
const todayStr = () => toDateStr(new Date());
function toDateStr(d) {
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}
function offsetDate(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}
function fromDateStr(s) { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); }
/* Next date of a repeating task: never in the past, and on its Repeat day when it is weekly with one */
function nextRepeat(t) {
  const today = todayStr(), from = t.due || today;
  const day = t.repeat === 'WEEKLY' ? ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].indexOf(t.repeatDay) : -1;
  if (day >= 0) {
    let d = offsetDate(from, 1); if (d < today) d = today;
    while (new Date(d + 'T12:00:00').getDay() !== day) d = offsetDate(d, 1);
    return d;
  }
  let due = nextDueDate(from, t.repeat);
  while (due && due < today) due = nextDueDate(due, t.repeat);
  return due;
}
function nextDueDate(dateStr, repeat) {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (repeat === 'DAILY')  { const dt = new Date(y, m-1, d+1); return toDateStr(dt); }
  if (repeat === 'WEEKLY') { const dt = new Date(y, m-1, d+7); return toDateStr(dt); }
  if (repeat === 'MONTHLY') {
    let ny = y, nm = m + 1; if (nm > 12) { nm = 1; ny++; }
    const clamp = Math.min(d, new Date(ny, nm, 0).getDate());
    return toDateStr(new Date(ny, nm-1, clamp));
  }
  if (repeat === 'YEARLY') {
    const clamp = Math.min(d, new Date(y+1, m, 0).getDate());
    return toDateStr(new Date(y+1, m-1, clamp));
  }
  return null;
}
function fmtDate(s, opts) { return fromDateStr(s).toLocaleDateString('en-US', opts); }
function fmtTime(h, m) {
  const am = h < 12; let hh = h % 12; if (hh === 0) hh = 12;
  return hh + ':' + String(m).padStart(2,'0') + (am ? ' AM' : ' PM');
}

/* ================= State ================= */
let screen = 'today';
let selectedDate = todayStr();
let calMonth = todayStr().slice(0, 7);          // 'YYYY-MM'
let taskFilter = null, levelFilter = null, exactOff = false;
let editingId = null;
let expandedTaskId = null;

/* ================= Day planner =================
   Work tasks are scheduled only inside the work window (9:00–17:00).
   Everything else (vision, skills, personal) gets the morning slot
   before work and the evening after it. */
/* Your day, adjustable under More → My day */
const HOURS = { day: '06:00', work: '09:00', lunch: '13:00', end: '18:00', night: '22:00' };
let DAY_START = 360, DAY_END = 1320, WORK_START = 540, WORK_END = 1080, LUNCH_START = 780, LUNCH_END = 840;
function applyHours() {
  const h = Object.assign({}, HOURS, prefs.hours), m = s => { const [a, b] = String(s).split(':').map(Number); return a * 60 + b; };
  const v = [h.day, h.work, h.end, h.night].map(m);
  if (v.some(isNaN) || !(v[0] <= v[1] && v[1] < v[2] && v[2] <= v[3])) return false;
  [DAY_START, WORK_START, WORK_END, DAY_END] = v;
  LUNCH_START = m(h.lunch); LUNCH_END = LUNCH_START + 60;
  return true;
}

function planDay(dateStr) {
  const isToday = dateStr === todayStr();
  const dayTasks = tasks.filter(t => t.due === dateStr);
  const completed = dayTasks.filter(t => t.done);
  const pending = dayTasks.filter(t => !t.done);
  // Overdue tasks go to morning triage instead of silently flooding today
  const triage = isToday
    ? tasks.filter(t => t.due && t.due < dateStr && !t.done && t.type !== 'Meeting')
        .sort((a, b) => pri(b.priority).weight - pri(a.priority).weight)
    : [];

  let nowCursor = 0;
  if (isToday) {
    const now = new Date();
    nowCursor = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15;
  }

  const blocks = [], overflow = [], busy = [[LUNCH_START, LUNCH_END]];
  // Fixed-time appointments anchor first; everything else flows around them
  const fixed = pending.filter(t => t.fixedTime);
  const flex = pending.filter(t => !t.fixedTime);
  for (const t of fixed) {
    const [h, m] = t.fixedTime.split(':').map(Number);
    const start = h * 60 + m, end = start + Math.max(15, t.estimate || 30);
    blocks.push({ task: t, start, end, fixed: true });
    busy.push([start - 5, end + 5]);
  }
  busy.sort((a, b) => a[0] - b[0]);

  // Carve category windows: clamp to "now", subtract fixed appointments
  const carve = spans => {
    let wins = spans.map(([s, e]) => [Math.max(s, nowCursor), e]).filter(([s, e]) => s < e);
    for (const [bs, be] of busy) {
      const next = [];
      for (const [s, e] of wins) {
        if (be <= s || bs >= e) { next.push([s, e]); continue; }
        if (bs > s) next.push([s, bs]);
        if (be < e) next.push([be, e]);
      }
      wins = next;
    }
    return wins.map(([s, e]) => ({ cur: s, end: e }));
  };

  const byRank = list => list.sort((a, b) =>
    (b.inProgress ? 1 : 0) - (a.inProgress ? 1 : 0) || pri(b.priority).weight - pri(a.priority).weight ||
    (b.planner ? 1 : 0) - (a.planner ? 1 : 0) || a.estimate - b.estimate);

  const fill = (list, windows) => {
    for (const t of list) {
      const total = Math.max(15, t.estimate || 30);
      // Long tasks split into <=55-minute focus parts with 10-minute breaks
      const parts = total > 60 ? Math.ceil(total / 55) : 1;
      const per = Math.ceil(total / parts);
      const placed = [];
      for (let p = 0; p < parts; p++) {
        const win = windows.find(w => w.cur + per <= w.end);
        if (!win) break;
        placed.push({ start: win.cur, end: win.cur + per });
        win.cur += per + (parts > 1 ? 10 : 5);
      }
      if (placed.length < parts) { overflow.push(t); continue; }
      placed.forEach((pp, i) => blocks.push({
        task: t, start: pp.start, end: pp.end,
        part: parts > 1 ? (i + 1) + '/' + parts : null
      }));
    }
  };
  fill(byRank(flex.filter(t => t.category === 'WORK')), carve([[WORK_START, WORK_END]]));
  fill(byRank(flex.filter(t => t.category !== 'WORK')),
       carve([[DAY_START, WORK_START], [WORK_END, DAY_END]]));

  // Always inject the lunch break as a sentinel so the UI can show it
  blocks.push({ lunch: true, start: LUNCH_START, end: LUNCH_END });
  blocks.sort((a, b) => a.start - b.start);
  overflow.sort((a, b) => pri(b.priority).weight - pri(a.priority).weight);
  return { blocks, overflow, completed, triage };
}
