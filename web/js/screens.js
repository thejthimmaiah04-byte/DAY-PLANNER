/* ================= Rendering ================= */
const view = document.getElementById('view');
const esc = s => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let clockInterval = null;
function startLiveClock() {
  clearInterval(clockInterval);
  function tick() {
    const now = new Date();
    const hm = document.getElementById('liveHM');
    const sec = document.getElementById('liveSec');
    const dateEl = document.getElementById('liveDate');
    if (!hm) { clearInterval(clockInterval); return; }
    hm.textContent = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    if (dateEl) dateEl.textContent = now.toLocaleDateString('en-GB', { weekday:'long', day:'numeric' });
  }
  tick();
  clockInterval = setInterval(() => { if (!document.hidden) tick(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
}

function habitWeekData(t) {
  if (!t.repeat) return null;
  const seriesId = t.seriesId || t.id;
  const series = tasks.filter(x => (x.seriesId || x.id) === seriesId);
  const today = new Date();
  const todayDow = (today.getDay() + 6) % 7;
  const weekStatus = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() - todayDow + i);
    const ds = toDateStr(d);
    const task = series.find(x => x.due === ds);
    weekStatus.push({ date: ds, done: task ? task.done : false, hasTask: !!task });
  }
  let streak = 0;
  const sortedPast = series
    .filter(x => x.due && x.due <= todayStr())
    .sort((a, b) => b.due.localeCompare(a.due));
  for (const x of sortedPast) {
    if (x.due === todayStr() && !x.done && streak === 0) continue;
    if (x.done) streak++; else break;
  }
  return { weekStatus, streak };
}

/* A set time that has passed without the task being started */
function lateNote(t) {
  if (t.done || t.inProgress || t.due !== todayStr() || !/^\d\d:\d\d$/.test(t.fixedTime || '')) return '';
  const [h, m] = t.fixedTime.split(':').map(Number), n = new Date();
  return n.getHours() * 60 + n.getMinutes() > h * 60 + m + 15 ? (t.type === 'Meeting' ? 'Passed' : 'Late') : '';
}
function taskRowHTML(t, timeLabel, part) {
  const p = pri(t.priority);
  const subsDone = (t.subs && t.subs.length) ? t.subs.filter(s => s.done).length : 0;
  const subsTotal = (t.subs && t.subs.length) ? t.subs.length : 0;
  const subsPct = subsTotal ? Math.round(subsDone / subsTotal * 100) : 0;
  const isExpanded = expandedTaskId === t.id;

  // Collapsed sub-task progress bar (only when not expanded)
  let progressHTML = '';
  if (subsTotal > 0) {
    const SEGS = 28;
    const filled = Math.round(subsPct / 100 * SEGS);
    const segs = Array.from({length: SEGS}, (_, i) =>
      `<div class="retro-seg${i < filled ? ' on' : ''}"></div>`).join('');
    progressHTML = `<div class="retro-bar steps-bar" data-expand="${t.id}" role="button" tabindex="0" aria-expanded="${isExpanded}" aria-label="Steps: ${subsDone} of ${subsTotal} done">
      <div class="retro-segs">${segs}</div>
      <div class="retro-inline-label">
        <span class="retro-pct">${subsPct}<span style="font-size:9px;font-weight:400;opacity:0.5;letter-spacing:0;vertical-align:super;margin-left:1px">%</span></span>
        <span class="retro-label">${subsDone}/${subsTotal}</span>
      </div>
    </div>`;
  }

  // Inline expanded subtask list
  let subtasksHTML = '';
  if (isExpanded) {
    const rows = (t.subs || []).map((s, i) => `
      <div class="sub-inline-row" data-subtick="${t.id}" data-idx="${i}" role="checkbox" tabindex="0" aria-checked="${s.done ? 'true' : 'false'}" aria-label="${esc(s.text)}">
        <div class="sub-inline-check ${s.done ? 'done' : ''}">✓</div>
        <span class="sub-inline-text ${s.done ? 'struck' : ''}">${esc(s.text)}</span>
      </div>`).join('');
    subtasksHTML = `<div class="sub-inline-list">
      ${rows}
      <button class="sub-inline-add" data-addstep="${t.id}">+ Add step</button>
    </div>`;
  }

  // Habit strip for repeating tasks
  let habitHTML = '';
  if (t.repeat === 'DAILY' && !t.done) {
    const hw = habitWeekData(t);
    if (hw) {
      const todayDow = (new Date().getDay() + 6) % 7;
      const DOW_L = ['M','T','W','T','F','S','S'];
      const dots = DOW_L.map((lbl, i) => {
        const s = hw.weekStatus[i];
        const cls = s.done ? 'done' : i === todayDow ? 'cur' : i < todayDow ? 'miss' : 'fut';
        return `<div class="habit-day"><span class="habit-dow">${lbl}</span><div class="habit-circle ${cls}">${s.done ? '✓' : ''}</div></div>`;
      }).join('');
      habitHTML = `<div class="habit-strip">
        <div class="habit-streak-label">${hw.streak ? '🔥 ' + hw.streak + ' in a row' : 'Daily habit'}</div>
        <div class="habit-week">${dots}</div>
      </div>`;
    }
  }

  const late = lateNote(t);
  return `
    <div class="task-row ${t.done ? 'is-done' : ''}${isExpanded ? ' is-expanded' : ''}" data-id="${t.id}">
      <div class="check ${t.done ? 'done' : ''}" style="border-color:${t.done ? '' : p.color}" data-toggle="${t.id}" role="checkbox" tabindex="0" aria-checked="${t.done ? 'true' : 'false'}" aria-label="${esc(t.title)}">✓</div>
      <div class="task-main">
        <div class="task-title" data-edit="${t.id}" role="button" tabindex="0">${esc(t.title)}</div>
        <div class="task-meta">
          ${timeLabel ? `<span class="task-time${late === 'Late' ? ' late' : ''}">${timeLabel}${part ? ' · part ' + part : ''}${late ? ' · ' + late : ''}</span>` : ''}
          <span class="task-tags"><span class="pdot" style="background:${p.color}"></span>${t.planner ? plMeta(t) : p.label + ' · ' + cat(t.category).label}</span>
          <button type="button" class="st-chip ${t.done ? 'done' : t.inProgress ? 'prog' : ''}" data-status="${t.id}" aria-label="Status: ${taskStatus(t)}. Tap for ${nextStatus(t)}">${taskStatus(t)}</button>
        </div>
        ${progressHTML}
        ${subtasksHTML}
        ${habitHTML}
      </div>
    </div>`;
}

function emptyHTML(title, sub) {
  return `<div class="empty"><div class="empty-orb"></div><h3>${title}</h3><p>${sub}</p></div>`;
}

function retroBar(pct, label) {
  const SEGS = 28;
  const filled = Math.round(pct / 100 * SEGS);
  const segs = Array.from({length: SEGS}, (_, i) =>
    `<div class="retro-seg${i < filled ? ' on' : ''}"></div>`).join('');
  return `<div class="retro-bar" style="margin-top:0">
    <div class="retro-segs" style="height:28px">${segs}</div>
    <div class="retro-inline-label">
      <span class="retro-pct">${pct}<span style="font-size:9px;font-weight:400;opacity:0.5;letter-spacing:0;vertical-align:super;margin-left:1px">%</span></span>
      ${label ? `<span class="retro-label">${label}</span>` : ''}
    </div>
  </div>`;
}

/* ---- Focus timer ---- */
let focusTaskId = null, focusSeconds = 0, focusInterval = null;

function startFocus(taskId, minutes) {
  clearInterval(focusInterval);
  focusTaskId = taskId;
  focusSeconds = (minutes || 25) * 60;
  focusInterval = setInterval(() => {
    if (focusSeconds <= 0) {
      clearInterval(focusInterval);
      focusTaskId = null;
      if (Notification.permission === 'granted') showNotif('Focus session done! Take a break.', { icon: 'icon-192.png', tag: 'arc-focus' });
      render(); return;
    }
    focusSeconds--;
    const el = document.getElementById('focusTime');
    if (el) {
      const m = Math.floor(focusSeconds/60), s = focusSeconds%60;
      el.textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
    }
  }, 1000);
  render();
}
function stopFocus() { clearInterval(focusInterval); focusTaskId = null; focusSeconds = 0; render(); }
function focusBarHTML() {
  if (!focusTaskId) return '';
  const t = tasks.find(x=>x.id===focusTaskId);
  if (!t) return '';
  const m = Math.floor(focusSeconds/60), s = focusSeconds%60;
  return `<div class="focus-bar">
    <div class="focus-task-title">${esc(t.title)}</div>
    <div class="focus-time" id="focusTime">${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}</div>
    <button class="focus-stop" onclick="stopFocus()">Stop</button>
  </div>`;
}

/* ---- Now & Next widget ---- */
function nowNextWidget() {
  const plan = planDay(todayStr());
  if (!plan.blocks.length) return '';
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  // only set times are promises; tasks without one are offered, never counted down to
  const open = plan.blocks.filter(b => !b.lunch && !b.task.done);
  const cur = open.find(b => b.fixed && b.start <= nowMin && b.end > nowMin) || open.find(b => b.task.inProgress);
  const next = open.find(b => b.fixed && b.start > nowMin) || open.find(b => !b.fixed && b !== cur && (!cur || b.task.id !== cur.task.id));
  if (!cur && !next) return '';

  function col(block, label) {
    if (!block) return `<div class="nnw-col"><span class="nnw-label">${label}</span><span class="nnw-free">Free</span></div>`;
    const sh = Math.floor(block.start/60), sm = block.start%60;
    const eh = Math.floor(block.end/60),   em = block.end%60;
    return `<div class="nnw-col">
      <span class="nnw-label">${label}</span>
      <span class="nnw-name">${esc(block.task.title)}</span>
      <span class="nnw-sub">${block.task.inProgress ? 'In progress' : fmtTime(sh,sm) + ' – ' + fmtTime(eh,em)}</span>
    </div>`;
  }
  function countdown(block) {
    if (!block) return '';
    if (!block.fixed) return 'Any time today';
    const diff = block.start - nowMin;
    return diff < 60 ? `in ${diff}m` : `in ${Math.floor(diff/60)}h ${diff%60 ? diff%60+'m' : ''}`.trim();
  }

  const nextCol = next ? `<div class="nnw-col">
    <span class="nnw-label">Next</span>
    <span class="nnw-name">${esc(next.task.title)}</span>
    <span class="nnw-countdown">${countdown(next)}</span>
  </div>` : `<div class="nnw-col"><span class="nnw-label">Next</span><span class="nnw-free">You're free</span></div>`;

  return `<div class="nnw-card">${col(cur,'Now')}<div class="nnw-divider"></div>${nextCol}</div>`;
}

/* ---- Notification scheduling (lock-screen reminders) ---- */
let _notifTimers = [];
/* Tells you 10 minutes before and at the start of every timed task. Also runs every 20 s and when
   ARC wakes up, so a time that passed while the phone slept (up to an hour ago) is still announced. */
function checkTaskTimes() {
  if (typeof isNative === 'function' && isNative()) return;      // Android app: the system rings by itself
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes(), today = todayStr();
  const fired = safeJSON('arc.timeFired', {}); let changed = false;
  for (const k of Object.keys(fired)) if (!k.startsWith(today)) { delete fired[k]; changed = true; }
  for (const t of tasks) {
    if (t.done || t.due !== today || !/^\d\d:\d\d$/.test(t.fixedTime || '')) continue;
    const [h, m] = t.fixedTime.split(':').map(Number), late = nowMin - (h * 60 + m);
    const kind = late >= -10 && late < 0 ? 'soon' : late >= 0 && late <= 60 ? 'now' : null;
    if (!kind) continue;
    if (kind === 'now' && (t.alarm || (t.reminder === t.fixedTime && !t.reminderDate))) continue;   // its own alarm or reminder covers it
    const key = [today, t.id, t.fixedTime, kind].join('|');
    if (fired[key]) continue;
    fired[key] = 1; changed = true;
    const head = kind === 'soon' ? 'In ' + -late + ' min' : late < 3 ? 'Now' : 'Started at ' + fmtTime(h, m);
    if ('Notification' in window && Notification.permission === 'granted')
      showNotif(head + ': ' + t.title, { body: fmtTime(h, m) + ' · ' + taskStatus(t), icon: 'icon-192.png', tag: 'arc-' + t.id, renotify: true, vibrate: [200, 100, 200] });
    else if (!document.hidden) showUndo(head + ': ' + t.title, null);
    else { delete fired[key]; }                                  // nobody saw it: try again on return
  }
  if (changed) try { localStorage.setItem('arc.timeFired', JSON.stringify(fired)); } catch (e) { logErr(e); }
}
function scheduleNotifications() {
  _notifTimers.forEach(clearTimeout);
  _notifTimers = [];
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const today = todayStr(), now = Date.now();

  // Timed tasks: wake up exactly on time; checkTaskTimes decides what is due
  tasks.filter(t => t.due === today && !t.done && t.fixedTime).forEach(t => {
    const [h, m] = t.fixedTime.split(':').map(Number), startMs = new Date().setHours(h, m, 0, 0);
    [startMs - 10 * 60000, startMs].filter(x => x > now).forEach(x => _notifTimers.push(setTimeout(checkTaskTimes, x - now + 250)));
  });

  // Daily research task reminders (fires at the set time if task is active today)
  research.forEach(proj => {
    proj.tasks.forEach(rt => {
      if (rt.done || !rt.reminder || !rt.startDate || !rt.due) return;
      if (rt.startDate > today || rt.due < today) return;
      const [h, m] = rt.reminder.split(':').map(Number);
      const fireMs = new Date().setHours(h, m, 0, 0);
      const delay = fireMs - now;
      if (delay > 0) {
        _notifTimers.push(setTimeout(() => {
          showNotif('Research reminder', {
            body: `${rt.title} · ${proj.title}`,
            icon: 'icon-192.png',
            tag: 'arc-rp-' + rt.id,
            silent: false
          });
        }, delay));
      }
    });
  });
}

function updateAppBadge() {
  const count = tasks.filter(t => t.due === todayStr() && !t.done).length;
  if ('setAppBadge' in navigator) navigator.setAppBadge(count || 0).catch(()=>{});
}

function plannerBar() {
  return plReady() ? '' : `<div class="nnw-notif-bar">Your PLANNER sheet is not connected, so its tasks are not shown yet.
    <button type="button" onclick="openPlannerSettings()">Connect</button></div>`;
}
function notifPermBar() {
  if (exactOff) return `<div class="nnw-notif-bar">Reminders can come late. Allow "Alarms &amp; reminders" so they arrive on time.
    <button type="button" onclick="allowExactAlarms()">Allow</button></div>` + plannerBar();
  if (!plReady()) return plannerBar();
  if (!('Notification' in window) || Notification.permission !== 'default') return '';
  const hasTimed = tasks.some(t => t.due === todayStr() && t.fixedTime && !t.done);
  if (!hasTimed) return '';
  return `<div class="nnw-notif-bar">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--gold)" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
    Enable notifications to get reminders for today's scheduled tasks.
    <button onclick="Notification.requestPermission().then(p=>{if(p==='granted'){scheduleNotifications();}render()})">Enable</button>
  </div>`;
}

/* ---- Today ---- */
let triageOpen = false;
function renderToday() {
  const plan = planDay(todayStr());
  const plannedCount = new Set(plan.blocks.filter(b => !b.lunch).map(b => b.task.id)).size;
  const total = plannedCount + plan.overflow.length + plan.completed.length;
  const pct = total ? Math.round(plan.completed.length / total * 100) : 0;

  // Week strip
  const now = new Date();
  const todayDow = (now.getDay() + 6) % 7;
  const DOW = ['M','T','W','T','F','S','S'];
  let weekHtml = '';
  for (let i = 0; i < 7; i++) {
    const dt = new Date(now);
    dt.setDate(now.getDate() - todayDow + i);
    const ds = toDateStr(dt);
    const hasTasks = tasks.some(t => t.due === ds);
    const isToday = i === todayDow;
    const isPast = i < todayDow;
    weekHtml += `<div class="ws-day${isToday ? ' ws-today' : isPast ? ' ws-past' : ''}" data-date="${ds}">
      <span class="ws-dow">${DOW[i]}</span>
      <span class="ws-num">${dt.getDate()}</span>
      <span class="ws-dot${hasTasks ? '' : ' ws-dot-empty'}"></span>
    </div>`;
  }

  let html = `
    <div class="week-strip-wrap"><div class="week-strip">${weekHtml}</div></div>
    <div class="today-hero">
      <div class="hero-line"><div class="hero-date" id="liveDate"></div><span class="hero-hm" id="liveHM"></span></div>
      <div class="hero-action-row">
        <button type="button" class="brief-launch" id="briefBtn" style="margin:0">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v10M12 13a4 4 0 0 0 4-4M12 13a4 4 0 0 1-4-4" transform="translate(0,2)"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5" /></svg>
          ${new Date().getHours() >= 16 ? 'Evening wrap-up' : 'Morning brief'}
        </button>
        <button type="button" class="brief-launch hero-icon-btn" id="micBtn" style="margin:0;background:var(--gold);color:var(--on-gold);padding:0 14px" title="Say your tasks" aria-label="Talk to ARC">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>
        </button>
<button type="button" class="brief-launch hero-icon-btn" id="meetingBtn" style="margin:0;background:var(--surface2);color:var(--ivory);padding:0 14px" title="Meeting reports" aria-label="Meeting reports">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8M8 12V9M12 12V7M16 12v-2"/></svg>
        </button>
        <button type="button" class="brief-launch hero-icon-btn" id="searchBtn" style="margin:0;background:var(--surface2);color:var(--ivory);padding:0 14px" title="Search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        </button>
        <button type="button" class="brief-launch hero-icon-btn" id="alarmBtn" style="margin:0;background:var(--surface2);color:var(--ivory);padding:0 14px" title="Alarms" aria-label="Alarms">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
        </button>
      </div>
    </div>
    ${nowNextWidget()}
    ${notifPermBar()}
    ${focusBarHTML()}
    ${total > 0 ? retroBar(pct, `${plan.completed.length} of ${total} done`) : '<p style="color:var(--ivory-faint);font-size:13px;padding:4px 0 8px">Ready when you are.</p>'}`;

  if (plan.triage.length) {
    html += `<div class="triage">
      <div class="triage-head">${plan.triage.length} slipped from earlier</div>
      ${plan.triage.slice(0, triageOpen ? plan.triage.length : 3).map(t => `
        <div class="tri-row">
          <span class="tri-title">${esc(t.title)}</span>
          <button type="button" class="tri-btn gold" data-tri="today" data-id="${t.id}">Today</button>
          <button type="button" class="tri-btn" data-tri="tmr" data-id="${t.id}">Tomorrow</button>
          <button type="button" class="tri-btn" data-tri="drop" data-id="${t.id}">Drop</button>
        </div>`).join('')}
      ${plan.triage.length > 3 ? `<button type="button" class="tri-more" id="triMore">${triageOpen ? 'Show fewer' : 'Show ' + (plan.triage.length - 3) + ' more'}</button>` : ''}
    </div>`;
  }

  if (!total && !plan.triage.length) html += emptyHTML('A clear day', 'Add tasks and ARC will plan your day.');

  if (plan.blocks.length) {
    html += `<div class="section-label">Your plan</div>`;
    for (const b of plan.blocks) {
      if (b.lunch) {
        html += `<div class="lunch-break-row"><span class="lunch-icon">🍽</span><span class="lunch-label">Lunch</span><span class="lunch-time">1:00 – 2:00 PM</span></div>`;
      } else {
        try {
          html += taskRowHTML(b.task, b.fixed ? fmtTime(Math.floor(b.start/60), b.start%60) : 'Any time', b.part);
        } catch(e) {
          console.error('taskRowHTML failed for', b.task?.title, e);
          html += `<div style="padding:8px 12px;color:var(--terracotta);font-size:12px">⚠ Could not render: ${esc(b.task?.title||'task')}</div>`;
        }
      }
    }
  }
  if (plan.overflow.length) {
    html += `<div class="section-label">Didn't fit today</div>`;
    for (const t of plan.overflow) { try { html += taskRowHTML(t); } catch(e) { console.error('taskRowHTML overflow', e); } }
  }

  // Active research tasks: date range covers today, due today, or no date set (always show undated)
  const today2 = todayStr();
  const activeResearch = [];
  try {
  research.forEach(proj => {
    if (!Array.isArray(proj.tasks)) return;
    proj.tasks.forEach(rt => {
      if (rt.done) return;
      const inRange = rt.startDate && rt.due && rt.startDate <= today2 && rt.due >= today2;
      const dueToday = !rt.startDate && rt.due && rt.due === today2;
      const undated  = !rt.startDate && !rt.due;
      if (inRange || dueToday || undated) activeResearch.push({ proj, task: rt });
    });
  });
  } catch(e) { console.error('research section crashed', e); }
  if (activeResearch.length) {
    html += `<div class="section-label">Research · Active Today</div>`;
    // Build week day strings for streak dots (Mon-Sun of current week)
    const nowD = new Date();
    const todayDow2 = (nowD.getDay() + 6) % 7;
    const weekDays = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(nowD); d.setDate(nowD.getDate() - todayDow2 + i);
      weekDays.push(toDateStr(d));
    }
    const DOW2 = ['M','T','W','T','F','S','S'];
    activeResearch.forEach(({ proj, task: rt }) => {
      let dueLabel = '';
      if (rt.due) {
        const daysLeft = Math.round((new Date(rt.due) - new Date(today2)) / 86400000);
        dueLabel = ' · ' + (daysLeft === 0 ? 'due today' : `${daysLeft}d left`);
      }
      // Show streak dots only for multi-day tasks; dots are tappable to mark a day done
      const isMultiDay = rt.startDate && rt.due && rt.startDate < rt.due;
      const doneDays = Array.isArray(rt.completedDays) ? rt.completedDays : [];
      const streakDots = isMultiDay ? `<div style="display:flex;gap:8px;margin-top:7px;align-items:flex-end">
        ${weekDays.map((ds, i) => {
          const inRange = ds >= rt.startDate && ds <= rt.due;
          const isDone  = doneDays.includes(ds);
          const isToday3 = ds === today2;
          const isPast  = ds < today2;
          let bg, border, size;
          if (!inRange)       { bg = 'var(--hairline)'; border = 'none'; size = '7px'; }
          else if (isDone)    { bg = 'var(--gold)'; border = 'none'; size = '10px'; }
          else if (isToday3)  { bg = 'transparent'; border = '2px solid var(--gold)'; size = '10px'; }
          else if (isPast)    { bg = 'rgba(91,192,190,0.2)'; border = '1.5px solid rgba(91,192,190,0.4)'; size = '10px'; }
          else                { bg = 'rgba(91,192,190,0.15)'; border = 'none'; size = '9px'; }
          const tap = inRange ? `data-rpdaytick="${proj.id}" data-rpdaytickid="${rt.id}" data-rpdaytickdate="${ds}"` : '';
          return `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;${inRange?'cursor:pointer':''}">
            <span style="font-size:9px;color:${inRange?'var(--ivory-dim)':'var(--hairline)'}">${DOW2[i]}</span>
            <div ${tap} style="width:${size};height:${size};border-radius:50%;background:${bg};border:${border};box-sizing:border-box;${isDone?'display:flex;align-items:center;justify-content:center;font-size:7px;color:var(--on-gold)':''}">
              ${isDone ? '✓' : ''}
            </div>
          </div>`;
        }).join('')}
      </div>` : '';
      html += `<div class="task-row${rt.done?' is-done':''}">
        <div class="check${rt.done?' done':''}" data-rptick="${proj.id}" data-rpitem="tasks" data-rpitemid="${rt.id}" role="checkbox" tabindex="0" aria-checked="${rt.done ? 'true' : 'false'}" aria-label="${esc(rt.title)}">✓</div>
        <div class="task-main">
          <div class="task-title">${esc(rt.title)}</div>
          <div class="task-meta"><span style="color:var(--gold);opacity:0.85">${esc(proj.title)}</span>${dueLabel}</div>
          ${streakDots}
        </div>
      </div>`;
    });
  }

  if (plan.completed.length) {
    html += `<div class="section-label">Completed</div>`;
    for (const t of plan.completed) { try { html += taskRowHTML(t); } catch(e) { console.error('taskRowHTML completed', e); } }
  }
  html += `<div class="footer-space"></div>`;
  view.innerHTML = html;

  startLiveClock();

  view.querySelectorAll('.ws-day').forEach(el =>
    el.addEventListener('click', () => {
      selectedDate = el.dataset.date;
      screen = 'calendar';
      syncNav();
      renderCalendar();
    }));
}

/* ---- Tasks ---- */
let taskSearch = '', doneShown = 0;
/* Sheet tasks are described in the sheet's own words */
function plMeta(t) {
  const e = plExt(t), a = (PL_ATTENTION.find(x => x[0] === t.priority) || [])[1];
  return [a === 'None' ? '' : a, e.type === 'Meeting' ? 'Meeting' : e.level, t.repeat ? (REPEATS.find(r => r.id === t.repeat) || {}).label : '',
    e.qty ? e.qty + ' ' + e.unit : ''].filter(Boolean).map(x => esc(String(x).trim())).join(' · ');
}
function taskListHTML() {
  const q = taskSearch.trim().toLowerCase();
  const filtered = tasks.filter(t =>
    (!taskFilter || t.category === taskFilter) && (!levelFilter || plInLevel(t, levelFilter)) &&
    (!q || t.title.toLowerCase().includes(q) || (t.notes || '').toLowerCase().includes(q)));
  const pending = filtered.filter(t => !t.done).sort((a,b) =>
    pri(b.priority).weight - pri(a.priority).weight || (a.due||'9999').localeCompare(b.due||'9999'));
  const done = filtered.filter(t => t.done).sort((a,b) => (b.completedAt||0) - (a.completedAt||0));

  let html = '';
  if (!pending.length && !done.length)
    html += q ? emptyHTML('No matches', 'Try a different search.')
              : emptyHTML('Nothing here yet', 'Capture work, goals and skills to build your path.');
  if (pending.length) {
    const box = t => { const e = plExt(t), u = e.urgent === 'Yes', i = e.important === 'Yes'; return i ? (u ? 0 : 1) : (u ? 2 : 3); };
    const heads = ['Urgent and important', 'Important, not urgent', 'Urgent, not important', 'Not urgent, not important'];
    if (levelFilter) pending.sort((a, b) => box(a) - box(b) || (a.due || '9999').localeCompare(b.due || '9999') || (a.fixedTime || '99').localeCompare(b.fixedTime || '99'));
    else html += `<div class="section-label">Pending</div>`;
    let at = -1;
    for (const t of pending) {
      if (levelFilter && box(t) !== at) { at = box(t); html += `<div class="section-label">${heads[at]}</div>`; }
      const dueLabel = t.due ? (t.due === todayStr() ? 'Today' : fmtDate(t.due, {month:'short', day:'numeric'})) : '';
      html += taskRowHTML(t, dueLabel);
    }
  }
  if (done.length) {
    const n = Math.min(done.length, q ? Math.max(20, doneShown) : doneShown);
    if (n) html += `<div class="section-label">Done</div>` + done.slice(0, n).map(t => taskRowHTML(t)).join('');
    if (n < done.length) html += `<button type="button" class="ghost-btn" data-showdone>${n ? 'Show more' : 'Show'} completed (${done.length - n})</button>`;
  }
  return html + `<div class="footer-space"></div>`;
}
function renderTasks() {
  view.innerHTML = `<div class="screen-title">All tasks</div>
  <input type="text" id="taskSearch" placeholder="Search tasks…" value="${esc(taskSearch)}" style="margin-bottom:12px">
  <div class="chip-row">
    <button type="button" class="chip ${!taskFilter ? 'on':''}" data-filter="">All</button>
    ${CATEGORIES.map(c => `<button type="button" class="chip ${taskFilter===c.id?'on':''}" data-filter="${c.id}">${c.label}</button>`).join('')}
  </div>
  ${plReady() ? `<div class="chip-row" style="margin-top:8px" role="group" aria-label="PLANNER level">
    ${[...PL_LEVELS, 'Meeting'].map(l => `<button type="button" class="chip ${levelFilter===l?'on':''}" data-level="${l}" aria-pressed="${levelFilter===l}">${l === 'Meeting' ? 'Meetings' : l}</button>`).join('')}
  </div>` : ''}
  <div id="taskListWrap">${taskListHTML()}</div>`;
  view.querySelectorAll('[data-level]').forEach(el => el.addEventListener('click', () => {
    levelFilter = levelFilter === el.dataset.level ? null : el.dataset.level; renderTasks(); }));

  document.getElementById('taskSearch').addEventListener('input', e => {
    taskSearch = e.target.value;
    document.getElementById('taskListWrap').innerHTML = taskListHTML();
  });
  view.querySelectorAll('[data-filter]').forEach(el =>
    el.addEventListener('click', () => { taskFilter = el.dataset.filter || null; renderTasks(); }));
}

/* ---- Calendar ---- */
function renderCalendar() {
  const [y, m] = calMonth.split('-').map(Number);
  const first = new Date(y, m-1, 1);
  const daysInMonth = new Date(y, m, 0).getDate();
  const firstDow = (first.getDay() + 6) % 7;          // Monday = 0
  const monthName = first.toLocaleDateString('en-US', {month:'long', year:'numeric'});
  const byDay = {};
  for (const t of tasks) if (t.due) (byDay[t.due] = byDay[t.due] || []).push(t);

  // ── Multi-day span bars ──────────────────────────────────────────────────
  const SPAN_PALETTE = ['#E8776F','#6EA2E8','#8BC99B','#B49AE6','#E2B65C','#5BC0BE','#E2A25C','#E08FA8'];
  const multiDay = tasks.filter(t => t.startDate && t.due && t.startDate < t.due);
  const sortedMulti = [...multiDay].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const spanMeta = {};
  const laneEnds = [];
  sortedMulti.forEach((t, i) => {
    let lane = laneEnds.findIndex(e => t.startDate > e);
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(t.due); }
    else laneEnds[lane] = t.due;
    spanMeta[t.id] = { color: SPAN_PALETTE[i % SPAN_PALETTE.length], lane };
  });

  const monthStartStr = calMonth + '-01';
  const monthEndStr   = calMonth + '-' + String(daysInMonth).padStart(2, '0');

  // Build per-day bar data (avoids CSS grid explicit/auto-placement conflict)
  const spansByDay = {};
  for (const t of sortedMulti) {
    const meta = spanMeta[t.id];
    const vS = t.startDate < monthStartStr ? monthStartStr : t.startDate;
    const vE = t.due > monthEndStr ? monthEndStr : t.due;
    if (vS > monthEndStr || vE < monthStartStr) continue;
    const sd2 = parseInt(vS.slice(8)), ed2 = parseInt(vE.slice(8));
    for (let day = sd2; day <= ed2; day++) {
      const ds2 = calMonth + '-' + String(day).padStart(2, '0');
      if (!spansByDay[ds2]) spansByDay[ds2] = [];
      spansByDay[ds2].push({
        color: meta.color,
        lane: meta.lane,
        isStart: ds2 === t.startDate || (t.startDate < monthStartStr && day === sd2),
        isEnd:   ds2 === t.due       || (t.due > monthEndStr         && day === ed2),
        title: t.title
      });
    }
  }

  const calEmail = prefs.calendarEmail || '';
  let html = `<div class="cal-head">
      <div class="screen-title">${monthName}</div>
      <button class="cal-nav" id="calPrev">‹</button>
      <button class="cal-nav" id="calNext">›</button>
      <button class="cal-nav" id="calSyncBtn" title="Sync from Google Calendar" style="font-size:16px;padding:0 6px;">⟳</button>
    </div>
    <div class="cal-email-row" id="calEmailRow">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex:none;opacity:.55"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 7l10 7 10-7"/></svg>
      <input type="email" id="calEmailInline" class="cal-email-input" placeholder="Set calendar email…" value="${esc(calEmail)}" autocomplete="email">
      ${calEmail ? `<button class="cal-email-sync" id="calEmailSyncNow" title="Sync now">⟳</button>` : ''}
    </div>
    <div class="cal-grid">
      ${['M','T','W','T','F','S','S'].map(d => `<div class="cal-dow">${d}</div>`).join('')}`;

  for (let i = 0; i < firstDow; i++) html += `<div></div>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = calMonth + '-' + String(d).padStart(2,'0');
    const cls = (ds === selectedDate ? 'sel' : ds === todayStr() ? 'today' : '');
    const dots = (byDay[ds] || []).slice(0, 3)
      .map(t => `<i style="background:${ds === selectedDate ? 'var(--on-gold)' : pri(t.priority).color}"></i>`).join('');
    const spansHere = (spansByDay[ds] || []).slice().sort((a, b) => a.lane - b.lane);
    const barsHtml = spansHere.map(s => {
      const rL = s.isStart ? '3px' : '0';
      const rR = s.isEnd   ? '3px' : '0';
      return `<div class="cal-bar-inner" style="background:${s.color};border-radius:${rL} ${rR} ${rR} ${rL}" title="${esc(s.title)}"></div>`;
    }).join('');
    html += `<div class="cal-cell-outer" data-date="${ds}">`;
    html += `<div class="cal-cell ${cls}"><span class="n">${d}</span><span class="cal-dots">${dots}</span></div>`;
    if (spansHere.length) html += `<div class="cal-bar-slot">${barsHtml}</div>`;
    html += `</div>`;
  }
  html += `</div>`;

  const dayTasks = tasks.filter(t =>
    t.due === selectedDate ||
    (t.startDate && t.startDate <= selectedDate && t.due >= selectedDate)
  ).sort((a,b) => (a.done - b.done) || pri(b.priority).weight - pri(a.priority).weight);
  html += `<div class="section-label">${fmtDate(selectedDate, {weekday:'long', month:'long', day:'numeric'})}</div>`;
  if (!dayTasks.length)
    html += `<p style="color:var(--ivory-dim);font-size:13px;padding:10px 0 4px">Nothing scheduled. Tap + to plan this day.</p>`;
  for (const t of dayTasks) {
    const timeLabel = t.fixedTime ? fmtTime(...t.fixedTime.split(':').map(Number)) : '';
    html += taskRowHTML(t, timeLabel);
  }
  html += `<div class="footer-space"></div>`;
  view.innerHTML = html;

  document.getElementById('calPrev').onclick = () => { shiftMonth(-1); };
  document.getElementById('calNext').onclick = () => { shiftMonth(1); };
  view.querySelectorAll('.cal-cell-outer[data-date]').forEach(el =>
    el.addEventListener('click', () => { selectedDate = el.dataset.date; renderCalendar(); }));

  const inlineEmail = document.getElementById('calEmailInline');
  if (inlineEmail) {
    inlineEmail.addEventListener('change', () => {
      prefs.calendarEmail = inlineEmail.value.trim();
      savePrefs();
      renderCalendar();
    });
    inlineEmail.addEventListener('keydown', e => {
      if (e.key === 'Enter') { inlineEmail.blur(); }
    });
  }
  const syncNow = document.getElementById('calEmailSyncNow');
  if (syncNow) {
    syncNow.onclick = () => openCalSheet();
  }
}
function shiftMonth(delta) {
  let [y, m] = calMonth.split('-').map(Number);
  m += delta; if (m === 0) { m = 12; y--; } if (m === 13) { m = 1; y++; }
  calMonth = y + '-' + String(m).padStart(2,'0');
  renderCalendar();
}

/* ---- Stats ---- */
function habitStats() {
  const bySeries = {};
  for (const t of tasks) {
    if (!t.repeat) continue;
    const k = t.seriesId || (t.title + '|' + t.repeat);
    (bySeries[k] = bySeries[k] || []).push(t);
  }
  return Object.values(bySeries).map(list => {
    list.sort((a, b) => (a.due || '').localeCompare(b.due || ''));
    const past = list.filter(t => t.due && t.due <= todayStr());
    let streak = 0;
    for (let i = past.length - 1; i >= 0; i--) {
      const t = past[i];
      if (t.due === todayStr() && !t.done && streak === 0) continue; // today isn't over yet
      if (t.done) streak++; else break;
    }
    return {
      title: list[list.length - 1].title,
      repeat: (REPEATS.find(r => r.id === list[0].repeat) || REPEATS[1]).label,
      streak,
      recent: past.slice(-14)
    };
  }).sort((a, b) => b.streak - a.streak);
}

function renderStats() {
  const now = new Date();
  const last7 = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now); d.setDate(d.getDate() - i); last7.push(toDateStr(d));
  }
  const week = tasks.filter(t => t.due && t.due >= last7[0] && t.due <= last7[6]);
  const dueW = week.reduce((s,t) => s + pri(t.priority).weight, 0);
  const doneW = week.filter(t => t.done).reduce((s,t) => s + pri(t.priority).weight, 0);
  const eff = dueW ? Math.round(doneW / dueW * 100) : 0;

  const doneAll = tasks.filter(t => t.done);
  const doneDays = new Set(doneAll.filter(t => t.completedAt).map(t => toDateStr(new Date(t.completedAt))));
  let streak = 0;
  let cur = new Date();
  if (!doneDays.has(toDateStr(cur))) cur.setDate(cur.getDate() - 1);
  while (doneDays.has(toDateStr(cur))) { streak++; cur.setDate(cur.getDate() - 1); }

  const perDay = last7.map(d => doneAll.filter(t => t.completedAt && toDateStr(new Date(t.completedAt)) === d).length);
  const maxDay = Math.max(1, ...perDay);
  const done7 = perDay.reduce((a, b) => a + b, 0);

  let html = `<div class="screen-title">Progress</div>
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-value">${doneAll.length}</div><div class="stat-label">tasks completed</div></div>
      <div class="stat-card"><div class="stat-value">${done7}</div><div class="stat-label">completed in the last 7 days</div></div>
      ${eff > 0 ? `<div class="stat-card"><div class="stat-value">${eff}<span style="font-size:0.5em;font-weight:400;opacity:0.5;vertical-align:super;margin-left:1px">%</span></div><div class="stat-label">done of what was due, 7 days</div></div>` : ''}
      ${streak > 0 ? `<div class="stat-card"><div class="stat-value">${streak}</div><div class="stat-label">${streak === 1 ? 'day' : 'days'} in a row</div></div>` : ''}
    </div>
    ${(() => {
      const habits = habitStats().filter(h => /daily|weekly/i.test(h.repeat));
      if (!habits.length) return '';
      return `<div class="section-label">Habit streaks</div>
      <div class="panel">
        ${habits.map(h => `
          <div class="cat-row">
            <div class="cat-top">${esc(h.title)}
              <span class="count">↻ ${h.repeat}</span>
              <span class="streak" style="margin-left:10px">🔥 ${h.streak}</span>
            </div>
            <div class="habit-dots">${h.recent.map(t =>
              `<i class="${t.done ? 'hit' : ''}" title="${t.due}"></i>`).join('')}</div>
          </div>`).join('')}
      </div>`;
    })()}

    <div class="section-label">Activity · last 12 weeks</div>
    <div class="panel">
      ${(() => {
        const counts = {};
        for (const t of doneAll) if (t.completedAt) {
          const d = toDateStr(new Date(t.completedAt));
          counts[d] = (counts[d] || 0) + 1;
        }
        // grid starts on the Monday 12 weeks back, columns = weeks
        const start = new Date();
        start.setDate(start.getDate() - 83 - ((new Date().getDay() + 6) % 7));
        let cells = '';
        for (let i = 0; i < 84 + ((new Date().getDay() + 6) % 7 + 1); i++) {
          const d = new Date(start); d.setDate(start.getDate() + i);
          if (d > new Date()) break;
          const c = counts[toDateStr(d)] || 0;
          const bg = c === 0 ? 'var(--hairline)'
                   : c === 1 ? 'rgba(91,192,190,.35)'
                   : c === 2 ? 'rgba(91,192,190,.65)' : 'var(--gold)';
          cells += `<i style="background:${bg}" title="${toDateStr(d)}: ${c}"></i>`;
        }
        return `<div class="hm">${cells}</div>`;
      })()}
    </div>

    <div class="section-label">Completions · last 7 days</div>
    <div class="panel"><div class="bars">
      ${last7.map((d, i) => `
        <div class="bar-col">
          ${perDay[i] ? `<div class="bar-count">${perDay[i]}</div>` : ''}
          <div class="bar ${perDay[i] ? '' : 'zero'}" style="height:${Math.max(3, perDay[i]/maxDay*90)}px"></div>
          <div class="bar-day">${fromDateStr(d).toLocaleDateString('en-US',{weekday:'short'}).slice(0,2)}</div>
        </div>`).join('')}
    </div></div>
    <div class="section-label">Balance by category</div>
    <div class="panel">
      ${CATEGORIES.map(c => {
        const inCat = tasks.filter(t => t.category === c.id);
        const dc = inCat.filter(t => t.done).length;
        const p = inCat.length ? dc / inCat.length * 100 : 0;
        return `<div class="cat-row">
          <div class="cat-top"><span class="pdot" style="background:${c.color}"></span>${c.label}
            <span class="count">${dc} / ${inCat.length}</span></div>
          <div class="cat-track"><div class="cat-fill" style="width:${p}%;background:${c.color}"></div></div>
        </div>`;
      }).join('')}
    </div>
    ${research.length ? `
    <div class="section-label">Research progress</div>
    <div class="panel">
      ${research.map(proj => {
        const total = proj.tasks.length;
        const done  = proj.tasks.filter(t => t.done).length;
        const pct   = total ? Math.round(done / total * 100) : 0;
        const active = proj.tasks.filter(t => !t.done && t.startDate && t.due && t.startDate <= todayStr() && t.due >= todayStr()).length;
        return `<div class="cat-row" style="cursor:pointer" onclick="screen='research';render()">
          <div class="cat-top">
            <span class="pdot" style="background:var(--gold)"></span>${esc(proj.title)}
            <span class="count">${done} / ${total} tasks${active ? ` · <span style="color:var(--gold)">${active} active</span>` : ''}</span>
          </div>
          <div class="cat-track"><div class="cat-fill" style="width:${pct}%;background:var(--gold)"></div></div>
        </div>`;
      }).join('')}
    </div>` : ''}
    <div class="section-label">Your data</div>
    <div class="data-btns">
      <button type="button" class="data-btn" id="btnExport">⬇ Export backup</button>
      <button type="button" class="data-btn" id="btnImport">⬆ Import backup</button>
    </div>
    <input type="file" id="importFile" accept=".json,application/json" style="display:none">
    <div class="footer-space"></div>`;
  view.innerHTML = html;

  document.getElementById('btnExport').addEventListener('click', exportBackup);
  document.getElementById('btnImport').addEventListener('click', () =>
    document.getElementById('importFile').click());
  document.getElementById('importFile').addEventListener('change', importBackup);
}

/* ---- Feedback ---- */
let activeFbId = null; // which entry has the add-point input open

function renderFeedback() {
  const sorted = [...feedbackEntries].sort((a, b) => b.createdAt - a.createdAt);
  let html = `<div class="screen-title">Feedback</div>`;
  if (!sorted.length) {
    html += `<div style="padding:48px 24px;text-align:center;color:var(--ivory-faint);font-size:15px;line-height:1.6">
      No feedback yet.<br>Tap <strong style="color:var(--gold)">+</strong> to add your first entry.
    </div>`;
  } else {
    sorted.forEach(fb => {
      const d = new Date(fb.createdAt);
      const dateStr = d.toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' });
      // Support both old text field and new points array
      const points = Array.isArray(fb.points) ? fb.points
        : (fb.text ? fb.text.split('\n').filter(Boolean) : []);
      const pointsHtml = points.map((p, i) =>
        `<div style="display:flex;align-items:flex-start;gap:8px;padding:5px 0;border-bottom:1px solid var(--hairline)">
          <span style="color:var(--gold);font-size:13px;margin-top:1px;flex:none">•</span>
          <span style="font-size:14px;color:var(--ivory-dim);line-height:1.55;flex:1">${esc(p)}</span>
          <button class="rp-delete-btn" data-fbdpt="${fb.id}" data-fbdptidx="${i}" style="padding:1px 5px;font-size:10px">✕</button>
        </div>`).join('');
      const addRow = activeFbId === fb.id
        ? `<div style="display:flex;gap:8px;margin-top:8px;align-items:center">
            <input id="fbPtInp_${fb.id}" class="rp-add-input" placeholder="Add a point…" style="flex:1" autofocus>
            <button class="rp-add-btn" data-fbptadd="${fb.id}">Add</button>
          </div>`
        : `<button style="margin-top:8px;font-size:12px;color:var(--gold);background:none;border:none;cursor:pointer;padding:0" data-fbptopen="${fb.id}">+ Add point</button>`;
      html += `<div class="panel" style="margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px">
          <div>
            <div style="font-size:15px;font-weight:600;color:var(--ivory)">${esc(fb.person)}</div>
            ${fb.role ? `<div style="font-size:12px;color:var(--gold);margin-top:2px">${esc(fb.role)}</div>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            <span style="font-size:11px;color:var(--ivory-faint)">${dateStr}</span>
            <button class="rp-delete-btn" data-fbdel="${fb.id}" style="padding:2px 6px">✕</button>
          </div>
        </div>
        ${pointsHtml}
        ${addRow}
      </div>`;
    });
  }
  html += `<div class="footer-space"></div>`;
  view.innerHTML = html;

  // Delete whole entry
  view.querySelectorAll('[data-fbdel]').forEach(btn => {
    btn.addEventListener('click', () => {
      feedbackEntries = feedbackEntries.filter(f => f.id !== btn.dataset.fbdel);
      if (activeFbId === btn.dataset.fbdel) activeFbId = null;
      saveFeedback(); renderFeedback();
    });
  });

  // Delete single point
  view.querySelectorAll('[data-fbdpt]').forEach(btn => {
    btn.addEventListener('click', () => {
      const fb = feedbackEntries.find(f => f.id === btn.dataset.fbdpt); if (!fb) return;
      if (!Array.isArray(fb.points)) fb.points = (fb.text||'').split('\n').filter(Boolean);
      fb.points.splice(Number(btn.dataset.fbdptidx), 1);
      saveFeedback(); renderFeedback();
    });
  });

  // Open add-point input
  view.querySelectorAll('[data-fbptopen]').forEach(btn => {
    btn.addEventListener('click', () => { activeFbId = btn.dataset.fbptopen; renderFeedback(); });
  });

  // Add a point
  const addPoint = (fbId) => {
    const inp = document.getElementById(`fbPtInp_${fbId}`); if (!inp) return;
    const val = inp.value.trim(); if (!val) { activeFbId = null; renderFeedback(); return; }
    const fb = feedbackEntries.find(f => f.id === fbId); if (!fb) return;
    if (!Array.isArray(fb.points)) fb.points = (fb.text||'').split('\n').filter(Boolean);
    fb.points.push(val);
    saveFeedback(); renderFeedback();
  };
  view.querySelectorAll('[data-fbptadd]').forEach(btn => {
    btn.addEventListener('click', () => addPoint(btn.dataset.fbptadd));
  });
  if (activeFbId) {
    const inp = document.getElementById(`fbPtInp_${activeFbId}`);
    if (inp) {
      inp.focus();
      inp.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') { ev.preventDefault(); addPoint(activeFbId); }
        if (ev.key === 'Escape') { activeFbId = null; renderFeedback(); }
      });
    }
  }
}

async function openFeedbackEditor() {
  const person = await arcModal({
    message: 'Who gave you this feedback?',
    input: true, placeholder: 'Name…',
    buttons: [{ label: 'Cancel', type: 'secondary', value: null }, { label: 'Next', type: 'primary' }]
  });
  if (!person) return;
  const role = await arcModal({
    message: `${person}'s role or company (optional)`,
    input: true, placeholder: 'e.g. Manager at Liana Trust…',
    buttons: [{ label: 'Skip', type: 'secondary', value: '' }, { label: 'Next', type: 'primary' }]
  });
  if (role === null) return;
  const newId = uid();
  feedbackEntries.push({ id: newId, person, role: role || '', points: [], createdAt: Date.now() });
  activeFbId = newId;
  saveFeedback(); renderFeedback();
}

function lastBackupText() {
  const d = localStorage.getItem('arc.lastBackup');
  if (!d) return 'Never backed up';
  const n = Math.round((new Date(todayStr() + 'T00:00:00') - new Date(d + 'T00:00:00')) / 86400000);
  return n <= 0 ? 'Backed up today' : 'Last backup ' + n + (n === 1 ? ' day ago' : ' days ago');
}
async function exportBackup() {
  const data = { app: 'arc', exported: new Date().toISOString(), tasks, vision, prefs, research, feedbackEntries, archive: safeJSON('arc.archive', []), reports: safeJSON('arc.reports', {}) };
  const ok = await saveFile('arc-backup-' + todayStr() + '.json', JSON.stringify(data, null, 2), 'application/json');
  if (ok) localStorage.setItem('arc.lastBackup', todayStr());
}
/* Browser: a download. Android app: the share sheet (Drive, Files, email…). True only if it went through. */
async function saveFile(name, text, type) {
  if (isNative()) {
    try {
      const P = window.Capacitor.Plugins;
      const f = await P.Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
      await P.Share.share({ title: name, files: [f.uri] });
      return true;
    } catch (e) { if (!/cancel/i.test(String(e && e.message))) { logErr(e); showUndo('The file could not be saved', null); } return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}
function importBackup(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if ((data.app !== 'arc' && data.app !== 'meridian') || !Array.isArray(data.tasks)) throw 0;
      const date = (data.exported || 'unknown date').slice(0, 10);
      arcModal({
        message: `Replace all current data with backup from ${date}? This cannot be undone.`,
        buttons: [
          { label: 'Cancel', type: 'secondary', value: false },
          { label: 'Restore', type: 'danger', value: true },
        ]
      }).then(ok => {
        if (!ok) return;
        tasks = plReady() ? data.tasks.filter(t => !t.planner).concat(tasks.filter(t => t.planner)) : data.tasks;   // the sheet stays the truth for its own tasks
        if (data.vision) { vision = Object.assign({ statement:'', target:'', milestones:[] }, data.vision); saveVision(); }
        if (data.prefs) { Object.assign(prefs, data.prefs); savePrefs(); }
        if (data.reports && typeof data.reports === 'object') storeLocal('arc.reports', Object.assign({}, safeJSON('arc.reports', {}), data.reports));
        if (Array.isArray(data.archive)) storeLocal('arc.archive', unionById(safeJSON('arc.archive', []), data.archive));
        applyHours();
        if (Array.isArray(data.research)) { research = data.research; saveResearch(); }
        if (Array.isArray(data.feedbackEntries)) { feedbackEntries = data.feedbackEntries; saveFeedback(); }
        save(); render();
      });
    } catch {
      arcModal({ message: 'That file is not a valid ARC backup.', buttons: [{ label: 'OK', type: 'primary', value: null }] });
    }
  };
  reader.readAsText(file);
  e.target.value = '';
}

/* ---- Milestone health ---- */
function milestoneHealth(ms) {
  if (!ms.target) return null;
  const now = new Date();
  const [ty, tm] = ms.target.split('-').map(Number);
  const targetDate = new Date(ty, tm - 1, 1);
  if (targetDate <= now) return { label: 'Overdue', color: '#E8776F' };
  const createdDate = ms.createdAt ? new Date(ms.createdAt) : new Date(now.getFullYear() - 1, now.getMonth());
  const totalMs = Math.max(1, targetDate - createdDate);
  const elapsedMs = now - createdDate;
  const expected = Math.min(1, elapsedMs / totalMs);
  const actual = milestoneProgress(ms);
  const gap = expected - actual;
  if (gap > 0.25) return { label: 'Off track', color: '#E8776F' };
  if (gap > 0.12) return { label: 'At risk', color: '#E2B65C' };
  return { label: 'On track', color: '#8BC99B' };
}

/* ---- Vision ---- */
function renderVision() {
  const months = (() => {
    if (!vision.target) return null;
    const [ty, tm] = vision.target.split('-').map(Number);
    const now = new Date();
    return (ty - now.getFullYear()) * 12 + (tm - (now.getMonth() + 1));
  })();
  const overall = vision.milestones.length
    ? vision.milestones.reduce((s, m) => s + milestoneProgress(m), 0) / vision.milestones.length : 0;

  view.innerHTML = `
    <div class="screen-title">2-Year Vision</div>
    <textarea id="visStatement" placeholder="Who do you want to be in two years? Write it as if it is already true.">${esc(vision.statement)}</textarea>
    <div class="row" style="margin-top:12px">
      <input type="month" id="visTarget" value="${vision.target}" style="color-scheme:dark;background:var(--ink);border:1px solid var(--hairline);border-radius:10px;color:var(--ivory);padding:9px 12px;font-family:inherit;font-size:13px">
      <span class="vis-count">${
        months == null ? 'Set your target date' :
        months > 0 ? months + ' months remaining' :
        months === 0 ? 'This is the month.' : 'Target passed — set a new horizon'}</span>
    </div>

    <div class="section-label">Overall progress</div>
    <div class="progress-wrap" style="margin-top:6px">
      ${retroBar(Math.round(overall*100), '')}
    </div>

    <div class="section-label">Milestones</div>
    ${vision.milestones.length ? '' :
      `<p style="color:var(--ivory-dim);font-size:13px;line-height:1.6;padding:4px 0 8px">
        Break the vision into 4–8 concrete milestones. Then link tasks to them
        from the task editor (category: 2-Year Vision) — progress fills in by itself.</p>`}
    ${vision.milestones.map(ms => {
      const linked = tasks.filter(t => t.milestoneId === ms.id);
      const p = milestoneProgress(ms);
      const h = milestoneHealth(ms);
      return `<div class="panel" style="margin-bottom:10px">
        <div class="cat-top">
          ${linked.length ? '' : `<input type="checkbox" class="sub-check" data-msdone="${ms.id}" ${ms.done ? 'checked' : ''}>`}
          <span style="flex:1">${esc(ms.title)}</span>
          ${h ? `<span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:5px;background:${h.color}22;color:${h.color}">${h.label}</span>` : ''}
          <span class="count">${ms.target ? fmtMonth(ms.target) : ''}${linked.length ? ' · ' + linked.filter(t=>t.done).length + '/' + linked.length + ' tasks' : ''}</span>
          <button type="button" class="sub-del" data-msdel="${ms.id}" title="Delete">×</button>
        </div>
        <div class="cat-track" style="margin-top:10px"><div class="cat-fill" style="width:${p*100}%;background:var(--gold)"></div></div>
      </div>`;
    }).join('')}
    <div class="row" style="margin-top:6px">
      <input type="text" id="msNew" placeholder="New milestone…" style="flex:1">
      <input type="month" id="msNewT" style="color-scheme:dark;background:var(--ink);border:1px solid var(--hairline);border-radius:10px;color:var(--ivory);padding:11px 12px;font-family:inherit;font-size:13px">
      <button type="button" class="chip on" id="msAdd">Add</button>
    </div>
    <div class="footer-space"></div>`;

  document.getElementById('visStatement').addEventListener('change', e => {
    vision.statement = e.target.value; saveVision();
  });
  document.getElementById('visTarget').addEventListener('change', e => {
    vision.target = e.target.value; saveVision(); renderVision();
  });
  document.getElementById('msAdd').addEventListener('click', () => {
    const title = document.getElementById('msNew').value.trim();
    if (!title) return;
    vision.milestones.push({ id: 'ms' + Date.now(), title,
      target: document.getElementById('msNewT').value || '', done: false, createdAt: Date.now() });
    saveVision(); renderVision();
  });
  view.querySelectorAll('[data-msdel]').forEach(b => b.addEventListener('click', () => {
    arcModal({
      message: 'Delete this milestone? Linked tasks will stay but lose their milestone link.',
      buttons: [
        { label: 'Cancel', type: 'secondary', value: false },
        { label: 'Delete', type: 'danger', value: true },
      ]
    }).then(ok => {
      if (!ok) return;
      vision.milestones = vision.milestones.filter(m => m.id !== b.dataset.msdel);
      saveVision(); renderVision();
    });
  }));
  view.querySelectorAll('[data-msdone]').forEach(c => c.addEventListener('change', () => {
    const ms = vision.milestones.find(m => m.id === c.dataset.msdone);
    ms.done = c.checked; saveVision(); renderVision();
  }));
}
function fmtMonth(m) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}
