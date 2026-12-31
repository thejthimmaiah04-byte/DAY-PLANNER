/* ================= Reminders (while app is open) ================= */
function checkReminders() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const today = todayStr();
  for (const t of tasks) {
    if (t.done || !t.reminder || t.notifiedAt || t.alarm) continue;
    const fireDate = t.reminderDate || t.due;
    if (fireDate !== today) continue;
    const [h, m] = t.reminder.split(':').map(Number);
    if (nowMin >= h * 60 + m) {
      const dueNote = t.reminderDate && t.due && t.reminderDate !== t.due ? ` · Due ${t.due}` : '';
      showNotif(t.title, { body: pri(t.priority).label + ' · ' + cat(t.category).label + dueNote, icon: 'icon-192.png', tag: 'meridian-' + t.id });
      t.notifiedAt = Date.now();
      save();
    }
  }
}
const remindTick = () => { try { checkReminders(); checkTaskTimes(); } catch(e) { console.error('reminders', e); } };
setInterval(remindTick, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) remindTick(); });
setTimeout(remindTick, 0);

/* ================= Alarms =================
   Morning brief, evening wrap-up and per-task alarms.
   - While ARC is open: a full-screen alarm with a repeating chime + vibration.
   - If ARC was asleep and the time passed (within a window): a quiet "missed" screen on return.
   - Backgrounded with notifications allowed: a sticky notification (tap -> alarm screen).
   - Fully closed phone: the calendar export (.ics) hands the alarm to the calendar app. */
const ALARM_DEFAULTS = { morning: { on: true, time: '06:30' }, evening: { on: true, time: '20:30' } };
const alarmCfg = k => Object.assign({}, ALARM_DEFAULTS[k], (prefs.alarms || {})[k]);
let alarmFired = safeJSON('arc.alarmFired', {});
let alarmSnoozes = safeJSON('arc.alarmSnoozes', []);
let alarmCurrent = null, alarmQueue = [], alarmCtx = null, alarmLoop = null, alarmStopAt = 0, alarmWake = null;
const alarmEl = document.getElementById('alarm');
const hhmmToMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const saveAlarmState = () => {
  try {
    localStorage.setItem('arc.alarmFired', JSON.stringify(alarmFired));
    localStorage.setItem('arc.alarmSnoozes', JSON.stringify(alarmSnoozes));
  } catch (e) { logErr(e); }
};

function morningBlurb() {
  const plan = planDay(todayStr());
  const planned = plan.blocks.filter(b => !b.lunch);
  const n = new Set(planned.map(b => b.task.id)).size + plan.overflow.length;
  if (!n && !plan.triage.length) return 'Nothing is planned yet. A good moment to set your top three.';
  let s = n + (n === 1 ? ' task' : ' tasks') + ' today.';
  if (planned[0]) s += ' First up: ' + planned[0].task.title + ' at ' +
    fmtTime(Math.floor(planned[0].start / 60), planned[0].start % 60) + '.';
  if (plan.triage.length) s += ' ' + plan.triage.length + ' slipped from earlier.';
  return s;
}
function eveningBlurb() {
  const open = tasks.filter(t => t.due === todayStr() && !t.done).length;
  return open
    ? open + (open === 1 ? ' task is' : ' tasks are') + ' still open. Let us see how tomorrow shifts.'
    : 'Everything for today is done. Take a minute to look at tomorrow.';
}
function alarmText(a) {
  if (a.kind === 'morning') return { title: 'Good morning', body: morningBlurb(), go: 'Start my brief' };
  if (a.kind === 'evening') return { title: 'Time to wrap up', body: eveningBlurb(), go: 'Start wrap-up' };
  if (a.kind === 'task') {
    const t = tasks.find(x => x.id === a.taskId);
    return { title: t ? t.title : 'Task', body: t ? pri(t.priority).label + ' · ' + cat(t.category).label : '', go: 'Mark done' };
  }
  return { title: 'Alarm test', body: 'If you can hear and see this, alarms work while ARC is open.', go: 'Got it' };
}

function ringOnce() {
  if (prefs.alarmSound === false) return;
  try {
    alarmCtx = alarmCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (alarmCtx.state === 'suspended') alarmCtx.resume();
    const t0 = alarmCtx.currentTime;
    [[659, 0], [880, .24], [1175, .48]].forEach(([f, dt]) => {
      const o = alarmCtx.createOscillator(), g = alarmCtx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + dt);
      g.gain.exponentialRampToValueAtTime(0.4, t0 + dt + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.7);
      o.connect(g); g.connect(alarmCtx.destination);
      o.start(t0 + dt); o.stop(t0 + dt + 0.75);
    });
  } catch (e) { logErr(e); }
  try { navigator.vibrate && navigator.vibrate([350, 150, 350]); } catch (e) { logErr(e); }
}
function stopRinging() {
  clearInterval(alarmLoop); alarmLoop = null;
  try { navigator.vibrate && navigator.vibrate(0); } catch (e) { logErr(e); }
}
function startRinging() {
  stopRinging();
  alarmStopAt = Date.now() + 90000;            // ring for 90 s, then stay silent on screen
  ringOnce();
  alarmLoop = setInterval(() => { if (Date.now() > alarmStopAt) stopRinging(); else ringOnce(); }, 2600);
}

function showAlarm(a, quiet) {
  if (alarmCurrent) { if (alarmCurrent.key !== a.key) alarmQueue.push([a, quiet]); return; }
  alarmCurrent = a;
  const x = alarmText(a);
  const now = new Date();
  document.getElementById('alarmKind').textContent =
    a.kind === 'task' ? 'Task alarm' : a.kind === 'test' ? 'Test' : a.kind === 'morning' ? 'Morning brief' : 'Evening wrap-up';
  document.getElementById('alarmTime').textContent = a.time ||
    String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  document.getElementById('alarmTitle').textContent = x.title;
  document.getElementById('alarmBody').textContent = (a.late && a.time ? 'Missed at ' + a.time + '. ' : '') + x.body;
  document.getElementById('alarmGo').textContent = x.go;
  document.getElementById('alarmSnooze').style.display = a.kind === 'test' ? 'none' : '';
  alarmEl.classList.toggle('quiet', !!quiet);
  alarmEl.classList.add('open');
  if (!quiet) startRinging();
  try {
    if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { alarmWake = l; }).catch(() => {});
  } catch (e) { logErr(e); }
}
function closeAlarm() {
  stopRinging();
  alarmEl.classList.remove('open');
  alarmCurrent = null;
  try { if (alarmWake) alarmWake.release(); } catch (e) { logErr(e); }
  alarmWake = null;
  if (alarmQueue.length) { const [a, q] = alarmQueue.shift(); setTimeout(() => showAlarm(a, q), 350); }
}
function snoozeAlarm(a, minutes) {
  alarmSnoozes.push({ at: Date.now() + minutes * 60000,
    a: { key: a.key + ':z' + Date.now(), kind: a.kind, taskId: a.taskId || null, time: a.time || '' } });
  saveAlarmState();
  showUndo('Snoozed for ' + minutes + ' min', null);
}
function alarmNotify(a) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const x = alarmText(a);
  showNotif(x.title, { body: x.body, icon: 'icon-192.png', badge: 'icon-192.png',
    tag: 'arc-alarm-' + a.kind + (a.taskId || ''), renotify: true, requireInteraction: true,
    vibrate: [300, 150, 300, 150, 300],
    data: { alarm: a.kind, taskId: a.taskId || null, time: a.time || '' } });
}

document.getElementById('alarmGo').addEventListener('click', () => {
  const a = alarmCurrent; closeAlarm(); if (!a) return;
  if (a.kind === 'morning') startBrief('morning');
  else if (a.kind === 'evening') startBrief('evening');
  else if (a.kind === 'task') { const t = tasks.find(x => x.id === a.taskId); if (t && !t.done) toggleTask(t.id); }
});
document.getElementById('alarmSnooze').addEventListener('click', () => {
  const a = alarmCurrent; closeAlarm(); if (a) snoozeAlarm(a, 10);
});
document.getElementById('alarmDismiss').addEventListener('click', closeAlarm);

function alarmTick() {
  const now = new Date(), today = todayStr();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let changed = false;
  const fire = (a, lateMin) => {
    if (alarmFired[a.key]) return;
    alarmFired[a.key] = Date.now(); changed = true;
    a.late = lateMin > 3;
    if (document.hidden) alarmNotify(a);
    showAlarm(a, a.late);                       // catching up after sleep: show quietly
  };
  for (const k of ['morning', 'evening']) {
    const cfg = alarmCfg(k);
    if (!cfg.on || !/^\d\d:\d\d$/.test(cfg.time)) continue;
    const at = hhmmToMin(cfg.time), key = k + ':' + today;
    if (alarmFired[key]) continue;
    if (localStorage.getItem('arc.briefDone.' + k) === today) { alarmFired[key] = Date.now(); changed = true; continue; }
    if (nowMin >= at && nowMin < at + 120) fire({ key, kind: k, time: cfg.time }, nowMin - at);
  }
  for (const t of tasks) {
    if (t.done || !t.alarm) continue;
    const day = t.reminder ? (t.reminderDate || t.due) : t.due;
    const time = t.reminder || t.fixedTime;
    if (!day || !time || day !== today) continue;
    const at = hhmmToMin(time);
    if (nowMin >= at && nowMin < at + 60) fire({ key: 'task:' + t.id + ':' + day + ':' + time, kind: 'task', taskId: t.id, time }, nowMin - at);
  }
  const nowMs = Date.now();
  const dueSn = alarmSnoozes.filter(s => s.at <= nowMs);
  if (dueSn.length) {
    alarmSnoozes = alarmSnoozes.filter(s => s.at > nowMs); changed = true;
    dueSn.forEach(s => { alarmFired[s.a.key] = nowMs; if (document.hidden) alarmNotify(s.a); showAlarm(s.a, false); });
  }
  for (const k of Object.keys(alarmFired)) if (nowMs - alarmFired[k] > 3 * 86400000) { delete alarmFired[k]; changed = true; }
  if (changed) saveAlarmState();
}
setInterval(() => { try { alarmTick(); } catch (e) { console.error('alarmTick', e); } }, 10000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { try { alarmTick(); } catch (e) { logErr(e); } } });
window.addEventListener('focus', () => { try { alarmTick(); } catch (e) { logErr(e); } });
try { alarmTick(); } catch (e) { console.error('alarmTick', e); }

/* Tapping the alarm notification lands here (via the service worker) */
/* ---- Inside the Android app: hand the next 2 days of alarms to the phone itself ----
   A web page cannot wake a locked phone, but the native wrapper can schedule exact notifications
   that fire even when ARC is closed. In a normal browser this does nothing. */
const isNative = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const nativeLN = () => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
let _nativeTimer = null, _nativeReady = false;
const hashId = s => { let x = 7; for (const c of s) x = (x * 31 + c.charCodeAt(0)) | 0; return Math.abs(x % 2000000000) + 1; };
function nativeAlarmList() {
  const out = [], now = Date.now(), horizon = now + 7 * 86400000, today = todayStr();
  const at = (day, hhmm) => { const [y, m, d] = day.split('-').map(Number), [H, M] = hhmm.split(':').map(Number); return new Date(y, m - 1, d, H, M, 0); };
  for (const dayOff of [0, 1, 2]) {
    const day = offsetDate(today, dayOff);
    for (const k of ['morning', 'evening']) {
      const cfg = alarmCfg(k); if (!cfg.on || !/^\d\d:\d\d$/.test(cfg.time)) continue;
      if (dayOff === 0 && localStorage.getItem('arc.briefDone.' + k) === day) continue;
      const when = at(day, cfg.time);
      out.push({ key: k + ':' + day, when, title: k === 'morning' ? 'Morning brief' : 'Evening wrap-up', body: k === 'morning' ? 'Tap to hear your day.' : 'Tap to wrap up and plan tomorrow.', extra: { alarm: k, time: cfg.time } });
    }
  }
  for (const t of tasks) {
    if (t.done) continue;
    if (!t.alarm) {                                              // timed tasks and plain reminders, even with ARC closed
      const tell = (day, time, body, tag) => { if (day && /^\d\d:\d\d$/.test(time || '')) out.push({ key: tag + ':' + t.id + ':' + day + ':' + time, when: at(day, time), title: t.title, body, extra: { alarm: 'task', taskId: t.id, time } }); };
      tell(t.due, t.fixedTime, 'Starts now', 'time');
      const rd = t.reminderDate || t.due;
      if (t.reminder && !(rd === t.due && t.reminder === t.fixedTime)) tell(rd, t.reminder, 'Reminder', 'rem');
      continue;
    }
    const day = t.reminder ? (t.reminderDate || t.due) : t.due, time = t.reminder || t.fixedTime;
    if (!day || !time) continue;
    out.push({ key: 'task:' + t.id + ':' + day + ':' + time, when: at(day, time), title: t.title, body: 'Task alarm · ' + time, extra: { alarm: 'task', taskId: t.id, time } });
  }
  return out.filter(a => a.when.getTime() > now + 5000 && a.when.getTime() < horizon);
}
async function nativeSyncAlarms() {
  const LN = nativeLN(); if (!isNative() || !LN) return;
  try {
    if (!_nativeReady) {
      let p = await LN.checkPermissions(); if (p.display !== 'granted') p = await LN.requestPermissions();
      if (p.display !== 'granted') return;
      try { await LN.createChannel({ id: 'arc_alarm', name: 'Alarms', description: 'Morning and evening briefs and task alarms', importance: 5, visibility: 1, vibration: true, lights: true }); } catch (e) { logErr(e); }
      _nativeReady = true;
    }
    try { const ex = await LN.checkExactNotificationSetting(); const off = ex.exact_alarm !== 'granted'; if (off !== exactOff) { exactOff = off; renderSoftly(); } } catch (e) { logErr(e); }
    const pend = await LN.getPending();
    if (pend.notifications.length) await LN.cancel({ notifications: pend.notifications.map(n => ({ id: n.id })) });
    const list = nativeAlarmList();
    if (list.length) await LN.schedule({ notifications: list.map(a => ({
      id: hashId(a.key), title: a.title, body: a.body, channelId: 'arc_alarm', extra: a.extra,
      schedule: { at: a.when, allowWhileIdle: true }, autoCancel: true })) });
  } catch (e) { console.warn('native alarms', e); }
}
/* Android only opens its permission page when the button on Today is tapped, never by itself */
function allowExactAlarms() { nativeLN().changeExactNotificationSetting().then(queueNativeAlarms).catch(logErr); }
function queueNativeAlarms() { if (!isNative()) return; clearTimeout(_nativeTimer); _nativeTimer = setTimeout(nativeSyncAlarms, 1500); }
(function initNative() {
  if (!isNative()) return;
  document.documentElement.classList.add('native');
  const LN = nativeLN();
  if (LN) LN.addListener('localNotificationActionPerformed', ev => { const x = ev.notification && ev.notification.extra; if (x) openAlarmFromNotification(x); });
  setTimeout(queueNativeAlarms, 2500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) queueNativeAlarms(); });
})();
function openAlarmFromNotification(d) {
  if (!d || !d.alarm) return;
  showAlarm({ key: 'open:' + d.alarm + ':' + Date.now(), kind: d.alarm, taskId: d.taskId || null, time: d.time || '' }, true);
}

/* ---- Calendar export: the only way a web app can ring a closed phone ---- */
const icsText = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsStamp = (day, hhmm) => day.replace(/-/g, '') + 'T' + hhmm.replace(':', '') + '00';
function buildAlarmICS() {
  const lines = [];
  const push = (...ls) => ls.forEach(l => { while (l.length > 74) { lines.push(l.slice(0, 74)); l = ' ' + l.slice(74); } lines.push(l); });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const today = todayStr(), now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  push('BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ARC//Day Planner//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH');
  const ev = (uid, title, desc, day, start, mins, daily) => {
    const s = hhmmToMin(start), e = Math.min(1439, s + Math.max(5, mins));
    const end = String(Math.floor(e / 60)).padStart(2, '0') + ':' + String(e % 60).padStart(2, '0');
    push('BEGIN:VEVENT', 'UID:' + uid + '@arc-planner', 'DTSTAMP:' + stamp,
      'DTSTART:' + icsStamp(day, start), 'DTEND:' + icsStamp(day, end));
    if (daily) push('RRULE:FREQ=DAILY');
    push('SUMMARY:' + icsText(title), 'DESCRIPTION:' + icsText(desc),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsText(title), 'TRIGGER:PT0S', 'END:VALARM', 'END:VEVENT');
  };
  let n = 0;
  for (const k of ['morning', 'evening']) {
    const cfg = alarmCfg(k); if (!cfg.on) continue;
    const startDay = nowMin >= hhmmToMin(cfg.time) ? offsetDate(today, 1) : today;
    ev('arc-' + k, k === 'morning' ? 'ARC - Morning brief' : 'ARC - Evening wrap-up',
       'Open ARC to ' + (k === 'morning' ? 'hear your morning brief.' : 'wrap up your day and plan tomorrow.'), startDay, cfg.time, 15, true);
    n++;
  }
  for (const t of tasks) {
    if (t.done || !t.alarm) continue;
    const day = t.reminder ? (t.reminderDate || t.due) : t.due, time = t.reminder || t.fixedTime;
    if (!day || !time || day < today || (day === today && nowMin >= hhmmToMin(time))) continue;
    ev('arc-task-' + t.id, 'ARC - ' + t.title, (t.notes || 'Task from ARC'), day, time, t.estimate || 30, false);
    n++;
  }
  push('END:VCALENDAR');
  return { text: lines.join('\r\n') + '\r\n', count: n };
}
async function downloadAlarmICS() {
  const { text, count } = buildAlarmICS();
  if (!count) { showUndo('Turn on an alarm first', null); return; }
  if (!(await saveFile('arc-alarms.ics', text, 'text/calendar'))) return;
  showUndo('Saved. Open the file to add ' + count + (count === 1 ? ' alarm' : ' alarms') + ' to your calendar', null);
}

/* ---- Alarm settings sheet ---- */
function openAlarmSettings() {
  history.pushState({ modal: 'editor', layer: 2 }, '', location.href);
  const row = (k, name, desc) => {
    const c = alarmCfg(k);
    return `<div class="al-row">
      <div class="al-label"><b>${name}</b><span>${desc}</span></div>
      <input type="time" data-altime="${k}" value="${c.time}" aria-label="${name} time">
      <label class="toggle"><input type="checkbox" data-alon="${k}" ${c.on ? 'checked' : ''} aria-label="${name} on"><span class="tk"></span></label>
    </div>`;
  };
  const perm = 'Notification' in window ? Notification.permission : 'denied';
  sheet.innerHTML = `
    <div class="sheet-handle"></div>
    <div class="sheet-head"><div class="sheet-title">Alarms</div>
      <button type="button" class="icon-btn" id="alClose" style="color:var(--ivory-dim)" aria-label="Close">✕</button></div>
    ${perm !== 'granted' && !isNative() ? `<div class="al-warn" id="alWarn"><span>Notifications are off, so alarms only show inside ARC.</span><button type="button" id="alAllow">Allow</button></div>` : ''}
    ${row('morning', 'Morning brief', 'Rings, then reads your day aloud')}
    ${row('evening', 'Evening wrap-up', 'Reviews today and re-plans tomorrow')}
    <div class="al-row"><div class="al-label"><b>Sound &amp; vibration</b><span>A soft chime that repeats until you answer</span></div>
      <label class="toggle"><input type="checkbox" id="alSound" ${prefs.alarmSound !== false ? 'checked' : ''} aria-label="Sound and vibration"><span class="tk"></span></label></div>
    <button type="button" class="ghost-btn" id="alTest">Test alarm</button>
    <div class="field-label">Task alarms</div>
    <p class="al-note">Open any task and switch on “Ring like an alarm”. It rings at the task's reminder time, or its start time if it has no reminder.</p>
    <div id="alWeb" ${isNative() ? 'hidden' : ''}><div class="field-label">When ARC is closed</div>
    <p class="al-note">A web app can only ring while it is open or recently used. To be alerted on a closed phone, add these alarms to your calendar once. Your calendar app will then notify you on time, every day.</p>
    <button type="button" class="primary-btn" id="alIcs">Add alarms to phone calendar</button></div>`;
  sheet.querySelector('#alClose').addEventListener('click', () => closeEditor());
  const allow = sheet.querySelector('#alAllow');
  if (allow) allow.addEventListener('click', () => {
    Notification.requestPermission().then(p => {
      const w = sheet.querySelector('#alWarn');
      if (p === 'granted') { scheduleNotifications(); if (w) w.remove(); }
      else if (w) w.querySelector('span').textContent = 'Notifications are blocked. Allow them in your browser site settings.';
    });
  });
  sheet.querySelectorAll('[data-altime]').forEach(i => i.addEventListener('change', () => {
    const k = i.dataset.altime;
    if (!/^\d\d:\d\d$/.test(i.value)) return;
    prefs.alarms = prefs.alarms || {};
    prefs.alarms[k] = Object.assign({}, alarmCfg(k), { time: i.value });
    savePrefs();
    delete alarmFired[k + ':' + todayStr()]; saveAlarmState();    // a new time can still ring today
  }));
  sheet.querySelectorAll('[data-alon]').forEach(i => i.addEventListener('change', () => {
    const k = i.dataset.alon;
    prefs.alarms = prefs.alarms || {};
    prefs.alarms[k] = Object.assign({}, alarmCfg(k), { on: i.checked });
    savePrefs();
  }));
  sheet.querySelector('#alSound').addEventListener('change', e => { prefs.alarmSound = e.target.checked; savePrefs(); });
  sheet.querySelector('#alTest').addEventListener('click', () => {
    closeEditor();
    const d = new Date();
    showAlarm({ key: 'test:' + Date.now(), kind: 'test',
      time: String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') }, false);
  });
  sheet.querySelector('#alIcs').addEventListener('click', downloadAlarmICS);
  overlay.classList.add('open'); sheet.classList.add('open');
}
