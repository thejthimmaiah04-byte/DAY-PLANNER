/* ================= PLANNER sheet (two-way) =================
   Tasks that live in the user's own PLANNER Google Sheet (TASKS tab).
   - t.planner     = the row's ID in the sheet's "ARC ID" column
   - t.plannerNew  = created here, not written to the sheet yet
   - arc.planner.base = each row as last seen in the sheet. Comparing against it gives the
     exact fields changed here, so edits made in the sheet to other fields are never overwritten.
   These tasks are left out of the ARC cloud copy: the sheet is their single home. */
const PL_BASIC = ['title', 'status', 'due', 'time', 'priority', 'repeat', 'notes'];
const PL_EXT = ['level', 'type', 'urgent', 'important', 'repeatDay', 'qty', 'unit', 'source'];   // need the newer Code.gs (v 2)
let plV = Number(localStorage.getItem('arc.planner.v')) || 1;
const plKeys = () => plV >= 2 ? [...PL_BASIC, ...PL_EXT] : PL_BASIC;
/* The dropdown choices of the TASKS tab, spelled as the sheet spells them */
const PL_LEVELS = ['Week', 'Month', 'Year', '5 Years'], PL_TYPES = ['Task', 'Meeting'], PL_DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const PL_ATTENTION = [['URGENT', 'Critical'], ['HIGH', 'Important'], ['MEDIUM', 'Adviced'], ['LOW', 'None']], PL_SOURCES = ['Manual', 'Google Calendar'];
const PL_DEFAULT = { level: 'Week', type: 'Task', urgent: 'No', important: 'Yes', repeatDay: '', qty: '', unit: '', source: 'Manual' };
let plBase = safeJSON('arc.planner.base', {});
let plTimer = null, plBusy = false, plAgain = false, plLast = 0, plNote = '', plGone = {}, plAsking = false;
const plReady = () => localStorage.getItem('arc.plannerOn') === '1' && !!plUrl() && !!sheetKey();
const plSaveBase = () => { try { localStorage.setItem('arc.planner.base', JSON.stringify(plBase)); } catch (e) { logErr(e); } };
const taskStatus = t => t.done ? 'Completed' : t.inProgress ? 'In Progress' : t.planned ? 'Planned' : 'Pending';   // Planned = blank Status in the sheet
const plTime = v => { const m = String(v || '').match(/^(\d{1,2}):(\d{2})/); return m ? m[1].padStart(2, '0') + ':' + m[2] : ''; };
function plNorm(r) {
  const ext = {}; PL_EXT.forEach(k => { if (r[k] !== undefined && r[k] !== null) ext[k] = String(r[k]).trim(); });
  return { ...ext, title: String(r.title || '').trim(),
    status: ['Completed', 'In Progress', ''].includes(r.status) ? r.status : 'Pending',
    due: r.due || '', time: plTime(r.time),
    priority: ['URGENT', 'HIGH', 'MEDIUM'].includes(r.priority) ? r.priority : 'LOW',
    repeat: ['DAILY', 'WEEKLY', 'MONTHLY'].includes(r.repeat) ? r.repeat : '',
    notes: String(r.notes || '').trim() };
}
const plExt = t => Object.fromEntries(PL_EXT.map(k => [k, t[k] === undefined || t[k] === null ? PL_DEFAULT[k] : t[k]]));
const plFields = t => plNorm({ ...plExt(t), title: t.title, status: t.planned && taskStatus(t) === 'Planned' ? '' : taskStatus(t), due: t.due, time: t.fixedTime, priority: t.priority, repeat: t.repeat, notes: t.notes });
/* New work tasks go to the sheet when it is connected */
function plTag(t) { if (plReady() && t.category === 'WORK') { t.planner = t.id; t.plannerNew = true; } return t; }
/* Every level and meetings, finished ones back to 1 January of last year (the Year overview needs them) */
const plInScope = r => !(r.status === 'Completed' && r.due && r.due < (Number(todayStr().slice(0, 4)) - 1) + '-01-01');
/* Same rule as the sheet's own WEEK tab: weekly tasks, plus anything open and due in the next 7 days */
function plInLevel(t, level) {
  if (!t.planner) return false;
  const e = plExt(t), today = todayStr();
  if (level === 'Meeting') return e.type === 'Meeting';
  if (e.type === 'Meeting') return false;
  return e.level === level || (level === 'Week' && !t.done && !!t.due && t.due >= today && t.due <= offsetDate(today, 6));
}
function plApply(t, f) {
  PL_EXT.forEach(k => { if (k in f) t[k] = f[k]; });
  if ('title' in f) t.title = f.title;
  if ('notes' in f) t.notes = f.notes;
  if ('priority' in f) t.priority = f.priority;
  if ('repeat' in f) t.repeat = f.repeat;
  if ('due' in f) { t.due = f.due || null; t.notifiedAt = null; }
  if ('time' in f) t.fixedTime = f.time || null;
  if ('status' in f) {
    const done = f.status === 'Completed';
    if (done && !t.done) {
      const past = t.due && t.due < todayStr();
      t.completedAt = past ? new Date(t.due + 'T' + (t.fixedTime || '12:00') + ':00').getTime() : t.due || !f.imported ? Date.now() : null;   // finished before ARC knew it, no date: unknown
      t.nextSpawned = true;      // completed in the sheet: the sheet decides what comes next
    }
    if (!done) t.completedAt = null;
    t.done = done; t.inProgress = f.status === 'In Progress'; t.planned = f.status === '';
  }
  t.updatedAt = Date.now();
}
function plOps() {
  const ops = [], sent = {}, held = [];
  for (const t of tasks) {
    if (!t.planner) continue;
    const f = plFields(t), b = plBase[t.planner];
    sent[t.planner] = f;
    if (t.plannerNew || !b) { ops.push({ op: 'add', id: t.planner, f }); continue; }
    const d = {}; plKeys().forEach(k => { if (k in b && f[k] !== b[k]) d[k] = f[k]; });
    if (Object.keys(d).length) ops.push({ op: 'set', id: t.planner, f: d });
  }
  const now = Date.now(), dels = [];
  for (const id of Object.keys(plBase)) {
    if (sent[id]) { delete plGone[id]; continue; }
    if (!plGone[id]) plGone[id] = now;
    if (now - plGone[id] < 5500) held.push(id);                 // still inside the Undo window
    else dels.push({ op: 'del', id, title: plBase[id].title });
  }
  return { ops, sent, held, dels };
}
function queuePlanner() {
  if (!plReady()) return;
  const { ops, held, dels } = plOps();
  if (!ops.length && !held.length && !dels.length) return;
  clearTimeout(plTimer);
  plTimer = setTimeout(plAuto, ops.length ? 1200 : 6000);
}
const plAuto = () => plSync().catch(() => {});      // background run: the message is kept in plNote
async function plCall(ops) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 45000);
  try {
    const r = await fetch(plUrl(), { method: 'POST', body: JSON.stringify({ action: 'planner', token: sheetKey(), ops }), signal: ctl.signal });
    const d = await r.json();
    if (d && d.error === 'key') throw new Error('The private key was not accepted. It must match ARC_TOKEN in Apps Script.');
    if (!d || !d.planner) throw new Error((d && d.error) || 'Your Apps Script is still the old version. Paste the new apps-script.gs and deploy a new version.');
    if (!d.ok) throw new Error(d.error || 'The sheet refused the change.');
    return d;
  } finally { clearTimeout(tm); }
}
async function plSync() {
  if (!plReady()) return;
  if (plBusy) { plAgain = true; return; }
  plBusy = true; clearTimeout(plTimer);
  try {
    const { ops, sent, held, dels } = plOps();
    if (dels.length > 3) {                                       // never empty the sheet by accident
      if (plAsking) return;
      plAsking = true;
      const ok = await arcModal({ message: 'Remove ' + dels.length + ' tasks from your PLANNER sheet too? They are no longer in ARC.',
        buttons: [{ label: 'Keep them', type: 'secondary', value: false }, { label: 'Remove from sheet', type: 'danger', value: true }] });
      plAsking = false;
      if (!ok) { dels.forEach(x => { delete plBase[x.id]; delete plGone[x.id]; }); dels.length = 0; }
    }
    ops.push(...dels);
    setSyncStatus('syncing', 'planner');
    const d = await plCall(ops);
    plMerge(d, sent, held, dels);
    plLast = Date.now(); plNote = '';
    localStorage.setItem('arc.planner.last', String(plLast));
    setSyncStatus('ok', 'planner');
    if (held.length) { clearTimeout(plTimer); plTimer = setTimeout(plAuto, 6000); }
  } catch (e) {
    plNote = e.name === 'AbortError' || e instanceof TypeError ? 'Could not reach the sheet. Changes are saved here and will be sent later.' : e.message;
    setSyncStatus('error', 'planner', 'PLANNER: ' + plNote);
    throw e;
  } finally {
    plBusy = false;
    if (plAgain) { plAgain = false; queuePlanner(); }
  }
}
function plMerge(d, sent, held, dels) {
  const failed = new Map((d.failed || []).map(x => [x.id, x.error])), rows = new Map(), before = JSON.stringify(tasks);
  (d.rows || []).forEach(r => rows.set(r.id, r));
  plV = d.v >= 2 ? 2 : 1; localStorage.setItem('arc.planner.v', String(plV));
  dels.forEach(x => { delete plBase[x.id]; delete plGone[x.id]; });   // done, or refused and re-read below
  const local = new Map(tasks.filter(t => t.planner).map(t => [t.planner, t]));
  for (const [id, r] of rows) {
    const f = plNorm(r), t = local.get(id);
    if (plV < 2) PL_EXT.forEach(k => { delete f[k]; });          // the older script cannot save these
    if (t) {
      const cur = plFields(t), was = sent[id] || cur, take = {};
      // a field edited here while the request was in flight stays, and goes out next time
      const old = plBase[id];
      plKeys().forEach(k => {
        if (old && !(k in old)) { if (!(t.extEdited || []).includes(k)) take[k] = f[k]; }   // first time this column is read
        else if (cur[k] === was[k] && cur[k] !== f[k]) take[k] = f[k];
      });
      if (plV >= 2) delete t.extEdited;
      else ['level', 'type'].forEach(k => { if (!(t.extEdited || []).includes(k)) t[k] = r[k] || ''; });
      if (Object.keys(take).length) plApply(t, take);
      delete t.plannerNew; plBase[id] = f;
    } else if (plBase[id] || sent[id]) {
      plBase[id] = f;                                            // deleted here a moment ago
    } else if (plInScope(r)) {
      const nt = { id: 'pl_' + id, planner: id, done: false, inProgress: false, completedAt: null, createdAt: Date.now(), updatedAt: Date.now(),
        notifiedAt: null, nextSpawned: false, seriesId: null, title: '', notes: '', category: 'WORK', priority: 'MEDIUM', estimate: 30,
        startDate: null, due: null, fixedTime: null, repeat: '', reminder: null, reminderDate: null, milestoneId: null, subs: [], alarm: false };
      plApply(nt, { ...plNorm({ level: r.level, type: r.type }), ...f, status: 'Pending' });
      plApply(nt, { status: f.status, imported: true });
      tasks.push(nt); plBase[id] = f;
    }
  }
  // rows that were removed in the sheet disappear here as well
  tasks = tasks.filter(t => !t.planner || t.plannerNew || rows.has(t.planner) || !sent[t.planner]);
  for (const id of Object.keys(plBase)) if (!rows.has(id)) { delete plBase[id]; delete plGone[id]; }
  plSaveBase();
  if (failed.size) showUndo('The sheet did not accept a change: ' + [...failed.values()][0], null);
  if (JSON.stringify(tasks) !== before) {
    localStorage.setItem('meridian.tasks', JSON.stringify(tasks));
    scheduleNotifications(); updateAppBadge(); queueNativeAlarms();
    taskSnap = snapTasks();
    renderSoftly();
  }
  if (tasks.some(t => t.planner && !t.plannerNew && plBase[t.planner] && plKeys().some(k => k in plBase[t.planner] && plFields(t)[k] !== plBase[t.planner][k]))) plAgain = true;
}
const plPoll = () => { if (plReady() && !document.hidden && Date.now() - plLast > 60000) plSync().catch(() => {}); };
setInterval(plPoll, 180000);
document.addEventListener('visibilitychange', plPoll);
window.addEventListener('online', plPoll);

function plStatusText() {
  if (localStorage.getItem('arc.plannerOn') !== '1') return 'Not connected';
  if (plNote) return plNote;
  const at = plLast || Number(localStorage.getItem('arc.planner.last')) || 0, n = tasks.filter(t => t.planner).length;
  return n + ' tasks' + (at ? ' · synced ' + new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
}
function openPlannerSettings() {
  history.pushState({ modal: 'editor', layer: 2 }, '', location.href);
  const on = localStorage.getItem('arc.plannerOn') === '1';
  const askN = !isNative() && 'Notification' in window && Notification.permission !== 'granted';
  sheet.innerHTML = `
    <div class="sheet-handle"></div>
    <div class="sheet-head"><div class="sheet-title">PLANNER sheet</div>
      <button type="button" class="icon-btn" id="plClose" style="color:var(--ivory-dim)" aria-label="Close">✕</button></div>
    <p class="al-note">Brings in the tasks and meetings of your TASKS tab: week, month, year and 5 years. Anything you add, edit, delete or mark here changes the sheet, and the other way round.</p>
    <div class="field-label">Web app link</div>
    <input type="text" id="plUrl" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(SHEET_URL)}" autocomplete="off" style="font-size:14px">
    <div class="field-label">Private key</div>
    <input type="password" id="plTok" placeholder="Same phrase as ARC_TOKEN" value="${esc(sheetKey())}" autocomplete="off" style="font-size:14px">
    <button type="button" class="primary-btn" id="plGo">${on ? 'Sync now' : 'Connect and bring in tasks'}</button>
    <div id="plMsg" class="al-note" role="status" style="min-height:20px">${on ? esc(plStatusText()) : ''}</div>
    ${askN ? '<button type="button" class="ghost-btn" id="plNotif">Allow notifications at task time</button>' : ''}
    ${on ? '<button type="button" class="ghost-btn" id="plOff">Disconnect</button>' : ''}
    <div class="field-label">One-time setup</div>
    <p class="al-note">1. In your PLANNER sheet: <b>Extensions → Apps Script</b>, paste <b>Code.gs</b>.<br>
      2. <b>Project Settings → Script properties</b>: add <b>ARC_TOKEN</b>, any long random phrase.<br>
      3. <b>Deploy → Manage deployments → Edit → New version → Deploy</b>. Approve the permission.<br>
      4. Paste the web app link and the same phrase above, then connect.</p>
    <p class="al-note">The first sync adds an "ARC ID" column at the right of the TASKS tab, so ARC finds the right row after you sort, and a hidden ARC_Data tab for its own backup. Please leave both there.</p>`;
  sheet.querySelector('#plClose').addEventListener('click', () => closeEditor());
  sheet.querySelector('#plGo').addEventListener('click', async e => {
    const msg = sheet.querySelector('#plMsg'), was = localStorage.getItem('arc.plannerOn'), btn = e.currentTarget;
    const key = sheet.querySelector('#plTok').value.trim();
    if (!key) { msg.textContent = 'Enter the private key first.'; return; }
    const link = sheet.querySelector('#plUrl').value.trim();
    if (!link || !/^https:\/\/script\.google\.com\/(a\/)?macros\/.+\/exec$/.test(link)) { msg.textContent = 'That link does not look right. It starts with https://script.google.com/macros/ and ends with /exec.'; return; }
    SHEET_URL = link; localStorage.setItem('arc.sheetUrl', link);
    { const i = document.getElementById('sheetUrlInput'); if (i) i.value = link; }
    localStorage.setItem('arc.gtToken', key);
    localStorage.setItem('arc.plannerOn', '1');
    btn.disabled = true; msg.style.color = ''; msg.textContent = 'Syncing…';
    try { await plSync(); msg.style.color = 'var(--sage)'; msg.textContent = 'Connected. ' + plStatusText(); btn.textContent = 'Sync now'; cloudSync(); }
    catch (err) { if (was !== '1') localStorage.removeItem('arc.plannerOn'); msg.style.color = 'var(--terracotta)'; msg.textContent = plNote || String(err.message); }
    btn.disabled = false;
  });
  const n = sheet.querySelector('#plNotif');
  if (n) n.addEventListener('click', () => Notification.requestPermission().then(p => {
    n.textContent = p === 'granted' ? 'Notifications are on' : 'Blocked. Allow them in your browser site settings.';
    if (p === 'granted') scheduleNotifications();
  }));
  const off = sheet.querySelector('#plOff');
  if (off) off.addEventListener('click', () => {
    const unsent = plOps(), left = unsent.ops.length + unsent.held.length + unsent.dels.length;
    arcModal({ message: 'Disconnect the PLANNER sheet? Its tasks leave ARC but stay in the sheet.' + (left ? ' ' + left + ' change' + (left > 1 ? 's have' : ' has') + ' not reached the sheet yet and would be lost.' : ''),
      buttons: [{ label: 'Cancel', type: 'secondary', value: false }, { label: 'Disconnect', type: 'danger', value: true }] }).then(ok => {
      if (!ok) return;
      localStorage.removeItem('arc.plannerOn'); clearTimeout(plTimer);
      tasks = tasks.filter(t => !t.planner || t.plannerNew);
      tasks.forEach(t => { delete t.planner; delete t.plannerNew; });
      plBase = {}; plGone = {}; plNote = ''; plSaveBase(); save(); closeEditor(); render();
    });
  });
  overlay.classList.add('open'); sheet.classList.add('open');
}

function scheduleScript() {
  const plan = planDay(todayStr());
  const taskBlocks = plan.blocks.filter(b => !b.lunch);
  if (!taskBlocks.length && !plan.overflow.length)
    return 'Your schedule is clear today. A good moment to invest in your two year vision — or simply rest.';
  const mins = taskBlocks.reduce((s, b) => s + (b.end - b.start), 0);
  const hours = mins >= 60 ? Math.floor(mins / 60) + (mins % 60 ? ' and a half' : '') + ' hours' : mins + ' minutes';
  const say = m => fmtTime(Math.floor(m / 60), m % 60).replace(':00', " o'clock");
  let s = 'Now, your day. You have ' + taskBlocks.length +
    (taskBlocks.length === 1 ? ' task' : ' tasks') + ' planned, about ' + hours + ' of focused effort. ';
  for (const b of taskBlocks)
    s += 'At ' + say(b.start) + ', ' + b.task.title + ' — ' + pri(b.task.priority).label.toLowerCase() +
         ' priority, ' + (b.end - b.start) + ' minutes. ';
  if (plan.overflow.length)
    s += 'Also on your list, when you find a moment: ' + plan.overflow.map(t => t.title).join('; ') + '.';
  return s;
}
