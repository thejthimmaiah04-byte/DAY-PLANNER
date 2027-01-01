/* ---- Meeting mode ---- */
let meetingExpandedId = null;

function renderMeeting() {
  const body = document.getElementById('meetingBody');
  if (!body) return;

  document.querySelectorAll('.meeting-toggle-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.mode === meetingMode));

  if (meetingMode === 'work') {
    const workTasks = tasks.filter(t => t.category === 'WORK');
    const inProgress = workTasks.filter(t => !t.done && t.inProgress).sort((a,b) => (b.priority?.weight||0)-(a.priority?.weight||0));
    const pending    = workTasks.filter(t => !t.done && !t.inProgress).sort((a,b) => (b.priority?.weight||0)-(a.priority?.weight||0));
    const done       = workTasks.filter(t => t.done).sort((a,b) => (b.completedAt||0)-(a.completedAt||0));

    function workTaskRow(t) {
      const isExp = meetingExpandedId === t.id;
      const isFb  = meetingFeedbackId === t.id;
      const subsDone = (t.subs||[]).filter(s=>s.done).length;
      const subsTotal = (t.subs||[]).length;
      const subCount = subsTotal ? `<span class="mt-sub-count">${subsDone}/${subsTotal}</span>` : '';
      const hasFeedback = !!(t.meetingNote && t.meetingNote.trim());

      let subsHTML = '';
      if (isExp) {
        const rows = (t.subs||[]).map((s,i) => `
          <div class="mt-sub-row">
            <div class="mt-sub-check${s.done?' done':''}" data-mtsub="${t.id}" data-idx="${i}">✓</div>
            <span class="mt-sub-text${s.done?' struck':''}">${esc(s.text)}</span>
            <button class="mt-sub-del" data-mtdelsub="${t.id}" data-idx="${i}">✕</button>
          </div>`).join('');
        subsHTML = `<div class="mt-subs">${rows}
          <div class="mt-sub-add-row">
            <input class="mt-sub-input" placeholder="Add subtask…" data-mtaddsub="${t.id}">
          </div>
        </div>`;
      }

      const feedbackHTML = isFb
        ? `<div class="mt-feedback-area">
            <textarea class="mt-feedback-input" id="fbInput_${t.id}" placeholder="Add feedback — what went well, what blocked you, next steps…">${esc(t.meetingNote||'')}</textarea>
            <button class="mt-feedback-save" data-mtfeedbacksave="${t.id}">Save</button>
          </div>`
        : hasFeedback
          ? `<div class="mt-feedback-existing">💬 ${esc(t.meetingNote)}</div>`
          : '';

      return `<div class="meeting-task${t.done?' done':''}">
        <div class="mt-row-head">
          <div class="mt-check${t.done?' done':''}" data-mttoggle="${t.id}">✓</div>
          <span class="meeting-task-title">${esc(t.title)}${subCount}</span>
          <button class="mt-fb-btn${hasFeedback?' has-note':''}" data-mtfb="${t.id}" title="Feedback">💬</button>
          <button class="mt-exp-btn" data-mtexp="${t.id}">${isExp?'▴':'▾'}</button>
          <button class="meeting-task-edit" data-edit="${t.id}">✎</button>
          <button class="mt-del-btn" data-mtdel="${t.id}">✕</button>
        </div>
        ${subsHTML}${feedbackHTML}
      </div>`;
    }

    let html = '';
    if (inProgress.length) { html += `<div class="meeting-group-label">Being worked on · ${inProgress.length}</div>${inProgress.map(workTaskRow).join('')}`; }
    if (pending.length)    { html += `<div class="meeting-group-label">Pending · ${pending.length}</div>${pending.map(workTaskRow).join('')}`; }
    if (done.length)       { html += `<div class="meeting-group-label">Completed tasks · ${done.length}</div>${done.map(workTaskRow).join('')}`; }
    if (!workTasks.length) html = `<div style="padding:30px 0 0;text-align:center;color:var(--ivory-faint);font-size:15px">No Work tasks yet</div>`;
    html += `<div class="mt-add-row">
      <input class="mt-add-input" id="mtAddWork" placeholder="Add a Work task…">
      <button class="mt-add-go" data-mtaddgo="work">+</button>
    </div><div class="footer-space"></div>`;
    body.innerHTML = html;

    // Enter key on subtask inputs
    body.querySelectorAll('.mt-sub-input').forEach(inp => {
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); mtAddSub(inp.dataset.mtaddsub, inp); } });
    });
    const workInp = body.querySelector('#mtAddWork');
    if (workInp) workInp.addEventListener('keydown', ev => { if (ev.key === 'Enter') mtAddWorkTask(workInp); });

    // Auto-expand feedback textareas (fallback for browsers without field-sizing:content)
    body.querySelectorAll('.mt-feedback-input').forEach(ta => {
      const resize = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
      ta.addEventListener('input', resize);
      resize();
    });

  } else {
    let html = '';
    if (!research.length) {
      html = `<div style="padding:30px 0;text-align:center;color:var(--ivory-faint);font-size:15px">No research projects yet</div>`;
    } else {
      research.forEach(proj => {
        const isExp = meetingExpandedId === proj.id;
        html += `<div class="meeting-group-label" style="cursor:pointer" data-mtprojexp="${proj.id}">${esc(proj.title)} <span style="color:var(--ivory-faint);font-size:11px">${isExp?'▴':'▾'}</span></div>`;
        if (isExp) {
          proj.tasks.forEach(t => {
            html += `<div class="meeting-task${t.done?' done':''}">
              <div class="mt-row-head">
                <div class="mt-check${t.done?' done':''}" data-rptick="${proj.id}" data-rpitem="tasks" data-rpitemid="${t.id}" role="checkbox" tabindex="0" aria-checked="${t.done ? 'true' : 'false'}" aria-label="${esc(t.title)}">✓</div>
                <span class="meeting-task-title">${esc(t.title)}</span>
                <button class="mt-del-btn" data-rpdel="${proj.id}" data-rpitem="tasks" data-rpitemid="${t.id}">✕</button>
              </div>
            </div>`;
          });
          html += `<div class="mt-add-row" style="margin-bottom:8px">
            <input class="mt-add-input" placeholder="Add task to ${esc(proj.title)}…" data-mtrpadd="${proj.id}">
            <button class="mt-add-go" data-mtrpaddgo="${proj.id}">+</button>
          </div>`;
        }
      });
    }
    html += `<div class="footer-space"></div>`;
    body.innerHTML = html;

    // Enter on research task inputs
    body.querySelectorAll('[data-mtrpadd]').forEach(inp => {
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') mtAddRpTask(inp.dataset.mtrpadd, inp); });
    });
  }
}

function mtAddSub(taskId, inp) {
  const val = inp.value.trim(); if (!val) return;
  const t = tasks.find(x => x.id === taskId); if (!t) return;
  if (!t.subs) t.subs = [];
  t.subs.push({ text: val, done: false });
  save(); renderMeeting();
}

function mtAddWorkTask(inp) {
  const val = inp.value.trim(); if (!val) return;
  const id = uid();
  tasks.push(plTag({ id, done: false, completedAt: null, createdAt: Date.now(),
    notifiedAt: null, nextSpawned: false, seriesId: null,
    title: val, notes: '', category: 'WORK', priority: 'MEDIUM',
    estimate: 30, due: todayStr(), fixedTime: null, repeat: '',
    reminder: null, reminderDate: null, subs: [], milestoneId: null }));
  save(); renderMeeting();
}

function mtAddRpTask(projId, inp) {
  const val = inp.value.trim(); if (!val) return;
  const proj = research.find(p => p.id === projId); if (!proj) return;
  proj.tasks.push({ id: uid(), title: val, done: false, notes: '', startDate: null, due: null, reminder: null, completedDays: [] });
  saveResearch(); renderMeeting();
}

function openMeeting() {
  const el = document.getElementById('meeting');
  if (!el) return;
  renderMeetingHome();
  el.classList.add('open');
}

function closeMeeting() {
  rp = null;
  const el = document.getElementById('meeting');
  if (el) el.classList.remove('open');
}

/* ---- Research screen ---- */
function rpItemsHTML(items, type, projId) {
  let html = items.map((item) => {
    if (type === 'tasks') {
      const isExp = expandedRpTaskId === item.id;
      const detail = isExp ? `
        <div style="width:100%;padding:6px 0 4px 30px">
          <textarea class="rp-notes-area" placeholder="Task notes…" style="min-height:56px;font-size:13px"
            data-rptasknotes="${projId}" data-rptaskid="${item.id}">${esc(item.notes||'')}</textarea>
          <div style="display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap">
            <span style="font-size:11px;color:var(--ivory-faint)">From</span>
            <input type="date" class="rp-date-input" value="${item.startDate||''}"
              data-rptaskstart="${projId}" data-rptaskid="${item.id}">
            <span style="font-size:11px;color:var(--ivory-faint)">To</span>
            <input type="date" class="rp-date-input" value="${item.due||''}"
              data-rptaskdue="${projId}" data-rptaskid="${item.id}">
          </div>
          <div style="display:flex;gap:8px;margin-top:6px;align-items:center">
            <span style="font-size:11px;color:var(--ivory-faint)">Daily reminder</span>
            <input type="time" class="rp-date-input" value="${item.reminder||''}"
              data-rptaskreminder="${projId}" data-rptaskid="${item.id}"
              style="width:110px" placeholder="--:--">
            ${item.reminder ? `<span style="font-size:11px;color:var(--gold)">🔔 ${item.reminder}</span>` : ''}
          </div>
        </div>` : '';
      return `<div class="rp-item" style="${isExp?'flex-wrap:wrap;align-items:flex-start;':''}">
        <div class="rp-check${item.done?' done':''}" data-rptick="${projId}" data-rpitem="${type}" data-rpitemid="${item.id}" role="checkbox" tabindex="0" aria-checked="${item.done ? 'true' : 'false'}" aria-label="${esc(item.title)}">✓</div>
        <span class="rp-item-text${item.done?' struck':''}" style="flex:1">${esc(item.title)}</span>
        <button class="rp-delete-btn" style="font-size:11px;padding:2px 4px" data-rptaskexp="${item.id}">${isExp?'▴':'▾'}</button>
        <button class="rp-delete-btn" data-rpdel="${projId}" data-rpitem="${type}" data-rpitemid="${item.id}">✕</button>
        ${detail}
      </div>`;
    }
    return `<div class="rp-item">
      <div class="rp-check${item.done?' done':''}" data-rptick="${projId}" data-rpitem="${type}" data-rpitemid="${item.id}" role="checkbox" tabindex="0" aria-checked="${item.done ? 'true' : 'false'}" aria-label="${esc(item.title)}">✓</div>
      <span class="rp-item-text${item.done?' struck':''}">${esc(item.title)}</span>
      ${type === 'targets' && item.targetDate
        ? `<span class="rp-target-date">${fmtDate(item.targetDate, {month:'short', day:'numeric'})}</span>`
        : ''}
      <button class="rp-delete-btn" data-rpdel="${projId}" data-rpitem="${type}" data-rpitemid="${item.id}">✕</button>
    </div>`;
  }).join('');
  if (type === 'targets') {
    html += `<div class="rp-add-row" style="flex-wrap:wrap;gap:6px">
      <input class="rp-add-input" placeholder="Add target…" style="flex:1;min-width:100px"
        data-rpadd="${projId}" data-rpitem="${type}">
      <input type="date" class="rp-date-input" data-rpdateadd="${projId}" min="${todayStr()}">
      <button class="rp-add-btn" data-rpaddgo="${projId}" data-rpitem="${type}">+ Add</button>
    </div>`;
  } else {
    html += `<div class="rp-add-row">
      <input class="rp-add-input" placeholder="Add task…"
        data-rpadd="${projId}" data-rpitem="${type}">
      <button class="rp-add-btn" data-rpaddgo="${projId}" data-rpitem="${type}">+ Add</button>
    </div>`;
  }
  return html;
}

function renderResearch() {
  const view = document.getElementById('view');
  if (researchTab === 'herp') { renderHerp(); return; }
  document.getElementById('fab').style.display = 'flex';
  let html = `<div style="padding:16px 0 4px;font-size:22px;font-weight:700;letter-spacing:-.5px">Research</div>` + researchTabsHTML();
  if (!research.length) {
    html += `<div class="empty" style="margin-top:60px">
      <div class="empty-orb"></div>
      <h3>No projects yet</h3>
      <p>Tap + to start a research project</p>
    </div>`;
  } else {
    research.forEach(proj => {
      const isOpen = expandedProjectId === proj.id;
      const tDone  = proj.tasks.filter(t=>t.done).length;
      const tgDone = proj.targets.filter(t=>t.done).length;
      const tTotal = proj.tasks.length;
      const tPct   = tTotal ? Math.round(tDone / tTotal * 100) : 0;
      const nextTask = proj.tasks.find(t => !t.done);
      const nextLabel = tTotal === 0 ? 'No tasks yet — tap to add'
                      : tDone === tTotal ? '✓ All tasks complete'
                      : `Next: ${nextTask ? nextTask.title : ''}`;
      html += `<div class="rp-tile${isOpen?' open':''}">
        <div class="rp-tile-head" data-rpopen="${proj.id}">
          <div class="rp-title-col">
            <span class="rp-title" data-rprename="${proj.id}" title="Tap to rename">${esc(proj.title)}</span>
            <div class="rp-next">${esc(nextLabel)}</div>
            <div class="rp-progress-track"><div class="rp-progress-fill" style="width:${tPct}%"></div></div>
          </div>
          <div class="rp-counts">
            <span class="rp-count">Tasks ${tDone}/${tTotal}</span>
            <span class="rp-count">Targets ${tgDone}/${proj.targets.length}</span>
          </div>
          <span class="rp-chevron">▾</span>
        </div>
        <div class="rp-body">
          <div class="rp-section-label">Research Question</div>
          <textarea class="rp-notes-area" data-rpquestion="${proj.id}" placeholder="What is the core question this research answers?" style="min-height:54px">${esc(proj.question||'')}</textarea>
          <div class="rp-section-label">Tasks</div>
          ${rpItemsHTML(proj.tasks,'tasks',proj.id)}
          <div class="rp-section-label">Targets</div>
          ${rpItemsHTML(proj.targets,'targets',proj.id)}
          <div class="rp-section-label">Notes</div>
          <textarea class="rp-notes-area" data-rpnotes="${proj.id}" placeholder="Research notes, links, findings…">${esc(proj.notes||'')}</textarea>
          <div style="text-align:right;margin-top:8px">
            <button class="rp-delete-btn" style="color:var(--terracotta);font-size:12px" data-rpdelproj="${proj.id}">Delete project</button>
          </div>
        </div>
      </div>`;
    });
  }
  html += `<div class="footer-space"></div>`;
  view.innerHTML = html;

  // Project notes + research question auto-save on blur
  view.querySelectorAll('.rp-notes-area').forEach(ta => {
    ta.addEventListener('blur', () => {
      if (ta.dataset.rpnotes) {
        const proj = research.find(p => p.id === ta.dataset.rpnotes);
        if (proj) { proj.notes = ta.value; saveResearch(); }
      } else if (ta.dataset.rpquestion) {
        const proj = research.find(p => p.id === ta.dataset.rpquestion);
        if (proj) { proj.question = ta.value; saveResearch(); }
      } else if (ta.dataset.rptasknotes) {
        const proj = research.find(p => p.id === ta.dataset.rptasknotes);
        const task = proj && proj.tasks.find(t => t.id === ta.dataset.rptaskid);
        if (task) { task.notes = ta.value; saveResearch(); }
      }
    });
  });

  // Task date range auto-save on change
  view.querySelectorAll('[data-rptaskstart],[data-rptaskdue],[data-rptaskreminder]').forEach(inp => {
    inp.addEventListener('change', () => {
      const projId = inp.dataset.rptaskstart || inp.dataset.rptaskdue || inp.dataset.rptaskreminder;
      const proj = research.find(p => p.id === projId);
      const task = proj && proj.tasks.find(t => t.id === inp.dataset.rptaskid);
      if (!task) return;
      if (inp.dataset.rptaskstart    !== undefined) task.startDate = inp.value || null;
      if (inp.dataset.rptaskdue      !== undefined) task.due       = inp.value || null;
      if (inp.dataset.rptaskreminder !== undefined) { task.reminder = inp.value || null; scheduleNotifications(); }
      saveResearch();
    });
  });
}

async function openResearchEditor() {
  const title = await arcModal({
    message: 'New research project',
    input: true, placeholder: 'Project title…',
    buttons: [
      { label: 'Cancel', type: 'secondary', value: null },
      { label: 'Create', type: 'primary' },
    ]
  });
  if (!title) return;
  research.push({ id: uid(), title, question: '', tasks: [], targets: [], notes: '' });
  saveResearch(); renderResearch();
}

function rpToggleItem(projId, type, itemId) {
  const proj = research.find(p => p.id === projId); if (!proj) return;
  const arr  = proj[type];
  const item = arr.find(i => i.id === itemId); if (!item) return;
  item.done = !item.done;
  saveResearch();
  if (screen === 'research') renderResearch();
  else if (screen === 'today') renderToday();
  else renderMeeting();
}

function rpDeleteItem(projId, type, itemId) {
  const proj = research.find(p => p.id === projId); if (!proj) return;
  proj[type] = proj[type].filter(i => i.id !== itemId);
  saveResearch(); renderResearch();
}

function rpAddItem(projId, type, input) {
  const val = input.value.trim(); if (!val) return;
  const proj = research.find(p => p.id === projId); if (!proj) return;
  const dateEl = type === 'targets' ? document.querySelector(`[data-rpdateadd="${projId}"]`) : null;
  const targetDate = dateEl ? dateEl.value : '';
  const item = type === 'tasks'
    ? { id: uid(), title: val, done: false, notes: '', startDate: null, due: null, reminder: null, completedDays: [] }
    : { id: uid(), title: val, done: false };
  if (targetDate) item.targetDate = targetDate;
  proj[type].push(item);
  expandedProjectId = projId;
  saveResearch(); renderResearch();
}

/* Spoken duration: 95 -> "an hour and 35 minutes" style, kept simple for TTS */
function fmtDur(min) {
  min = Math.round(min);
  if (min < 60) return min + (min === 1 ? ' minute' : ' minutes');
  const h = Math.floor(min / 60), m = min % 60;
  return h + (h === 1 ? ' hour' : ' hours') + (m ? ' ' + m + ' minutes' : '');
}

/* Everything the evening wrap-up says, plus the data needed to act on it.
   Tomorrow is simulated by temporarily pointing today's open tasks at it. */
function eveningWrapData() {
  const today = todayStr(), tom = offsetDate(today, 1);
  const plan = planDay(today);
  const doneN = plan.completed.length;
  const open = tasks.filter(t => t.due === today && !t.done)
    .sort((a, b) => pri(b.priority).weight - pri(a.priority).weight);
  const total = doneN + open.length;
  const focus = plan.completed.reduce((s, t) => s + (t.estimate || 30), 0);
  const mins = p => p.blocks.filter(b => !b.lunch).reduce((s, b) => s + (b.end - b.start), 0);
  const count = p => new Set(p.blocks.filter(b => !b.lunch).map(b => b.task.id)).size + p.overflow.length;

  let reviewText;
  if (!total) reviewText = 'Nothing was planned for today. A rest day counts too.';
  else {
    reviewText = 'You finished ' + doneN + ' of ' + total + (total === 1 ? ' task' : ' tasks') +
      (focus ? ', about ' + fmtDur(focus) + ' of focused work' : '') + '. ' +
      (doneN === total ? 'A clean sweep. Well done.' : doneN * 2 >= total ? 'Solid progress.' : 'A slower day. That happens.');
  }

  let openText = '', tomorrowText = '', bumped = [], displaced = [];
  if (open.length) {
    const list = open.slice(0, 5).map(t => t.title + (t.priority === 'URGENT' ? ', urgent' : '')).join('; ');
    openText = open.length + (open.length === 1 ? ' task is' : ' tasks are') + ' still open: ' + list +
      (open.length > 5 ? ', and ' + (open.length - 5) + ' more' : '') + '.';
    const demand = () => tasks.filter(t => t.due === tom && !t.done).reduce((s, t) => s + Math.max(15, t.estimate || 30), 0);
    const before = planDay(tom), demBefore = demand();
    const nBefore = tasks.filter(t => t.due === tom && !t.done).length;
    const saved = open.map(t => t.due);
    open.forEach(t => { t.due = tom; });
    let after, demAfter, nAfter;
    try { after = planDay(tom); demAfter = demand(); nAfter = tasks.filter(t => t.due === tom && !t.done).length; }
    finally { open.forEach((t, i) => { t.due = saved[i]; }); }
    const squeezed = after.overflow.filter(t => !before.overflow.some(o => o.id === t.id));
    bumped = squeezed.filter(t => open.some(o => o.id === t.id));          // moved tasks that will not fit
    displaced = squeezed.filter(t => !open.some(o => o.id === t.id));      // tomorrow's own tasks pushed out
    const names = list => {
      const shown = list.slice(0, 3).map(t => t.title);
      if (list.length > 3) return shown.join(', ') + ' and ' + (list.length - 3) + ' more';
      return shown.length > 1 ? shown.slice(0, -1).join(', ') + ' and ' + shown[shown.length - 1] : shown[0];
    };
    tomorrowText = 'If you move ' + (open.length === 1 ? 'it' : 'them') + ' to tomorrow, tomorrow grows from ' +
      nBefore + (nBefore === 1 ? ' task' : ' tasks') + ', about ' + fmtDur(demBefore) + ' of work, to ' +
      nAfter + (nAfter === 1 ? ' task' : ' tasks') + ', about ' + fmtDur(demAfter) + '. ';
    if (!squeezed.length) tomorrowText += 'It all fits in your day.';
    else {
      tomorrowText += 'Only ' + fmtDur(mins(after)) + ' of that fits in your day. ';
      if (bumped.length) tomorrowText += 'Of the tasks you are moving, ' + names(bumped) + ' would not fit. I suggest the day after for ' +
        (bumped.length === 1 ? 'it' : 'those') + '. ';
      if (displaced.length) tomorrowText += 'It would also push out ' + names(displaced) + ', already planned for tomorrow. ';
    }
    const first = after.blocks.find(b => !b.lunch);
    if (first) tomorrowText += 'Tomorrow starts with ' + first.task.title + ' at ' +
      fmtTime(Math.floor(first.start / 60), first.start % 60) + '.';
  }
  return { open, bumped, displaced, reviewText, openText, tomorrowText,
           closing: open.length ? 'That is the picture. Decide on your screen, then rest well.' : 'That is everything. Rest well.' };
}

async function offerRoll(w) {
  if (!w.open.length) return;
  localStorage.setItem('arc.wrapDone', todayStr());
  const n = w.open.length, tom = offsetDate(todayStr(), 1), day2 = offsetDate(todayStr(), 2);
  const note = w.bumped.length
    ? '\n' + w.bumped.length + ' will not fit tomorrow and ' + (w.bumped.length === 1 ? 'goes' : 'go') + ' to ' + fmtDate(day2, { weekday: 'long' }) + '.' : '';
  const squeeze = w.displaced.length
    ? '\n' + w.displaced.length + ' already planned for tomorrow will show as "didn\'t fit".' : '';
  const ok = await arcModal({
    message: 'Move ' + n + ' unfinished ' + (n === 1 ? 'task' : 'tasks') + ' to tomorrow?' + note + squeeze,
    buttons: [
      { label: 'Move them', type: 'primary', value: true },
      { label: 'Leave as is', type: 'secondary', value: false }
    ]
  });
  if (!ok) return;
  const prev = w.open.map(t => [t, t.due, t.updatedAt]);
  w.open.forEach(t => { t.due = w.bumped.some(b => b.id === t.id) ? day2 : tom; t.updatedAt = Date.now(); });
  save(); render();
  showUndo(n + (n === 1 ? ' task' : ' tasks') + ' moved', () => {
    prev.forEach(([t, due, upd]) => { t.due = due; t.updatedAt = upd; });
    save(); render();
  });
}

async function startBrief(mode) {
  if (briefRunning) return;
  if (mode !== 'morning' && mode !== 'evening') mode = new Date().getHours() >= 16 ? 'evening' : 'morning';
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  briefRunning = true; const run = ++briefRun, over = () => run !== briefRun;
  Speech.awake(true); briefNote('');
  try { localStorage.setItem('arc.briefDone.' + mode, todayStr()); } catch (e) { logErr(e); }
  briefEl.classList.add('open');
  renderPrefChips();

  const hour = new Date().getHours();
  const dayName = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  let sections, wrap = null;

  if (mode === 'evening') {
    wrap = eveningWrapData();
    sections = [
      { name: 'Welcome', get: async () => 'Good evening. Let us wrap up ' + dayName + '.' },
      { name: 'Today', get: async () => wrap.reviewText },
      ...(wrap.open.length ? [
        { name: 'Still open', get: async () => wrap.openText },
        { name: 'Tomorrow', get: async () => wrap.tomorrowText }] : []),
      { name: 'Go well', get: async () => wrap.closing },
    ];
  } else {
    const opening = (hour < 12 ? 'Good morning.' : hour < 17 ? 'Good afternoon.' : 'Good evening.') +
      ' Today is ' + dayName + '. Here is your brief.';
    // Start network work immediately so it's ready by the time the welcome ends
    const weatherJob = prefs.weather ? weatherScript().catch(() => null) : null;
    const newsJob = prefs.news ? newsScript().catch(() => null) : null;
    const herpJob = prefs.herp ? herpScript().catch(() => null) : null;
    sections = [
      { name: 'Welcome', get: async () => opening },
      ...(prefs.weather ? [{ name: 'Weather',
          get: async () => { const v = await weatherJob; if (!v) throw 0; return v; },
          fail: 'Weather is unavailable right now, moving on.' }] : []),
      ...(prefs.news ? [{ name: 'Headlines',
          get: async () => { const v = await newsJob; if (!v) throw 0; return v; },
          fail: 'The headlines are unavailable right now, moving on.' }] : []),
      ...(prefs.herp ? [{ name: 'Snakes & venom',
          get: async () => { const v = await herpJob; if (!v) throw 0; return v; },
          fail: 'The snake and venom update is unavailable right now, moving on.' }] : []),
      { name: 'Your day', get: async () => scheduleScript() },
      { name: 'Go well', get: async () => 'That is everything. Move with intention, one block at a time. Have a great day.' },
    ];
  }

  for (const sec of sections) {
    if (over()) return;
    skipRequested = false;
    briefSection.textContent = sec.name;
    briefText.textContent = '…';
    let text;
    try { text = await sec.get(); } catch { text = sec.fail; }
    if (over()) return;
    if (skipRequested || !text) continue;
    briefText.textContent = text;
    await speakText(text, () => over() || skipRequested);
  }
  if (over()) return;
  endBrief();
  if (wrap) offerRoll(wrap);
}

function endBrief() {
  briefRun++;
  Speech.stop(); Speech.awake(false);
  briefEl.classList.remove('open');
  briefRunning = false;
}

function renderPrefChips() {
  document.getElementById('prefWeather').classList.toggle('on', prefs.weather);
  document.getElementById('prefNews').classList.toggle('on', prefs.news);
  document.getElementById('prefHerp').classList.toggle('on', prefs.herp);
  populateVoicePanel();
}

function populateVoicePanel() {
  Speech.refresh();
  const sel = document.getElementById('voiceSel'), opts = Speech.options(), mine = Speech.chosen();
  sel.innerHTML = opts.length
    ? '<option value="">Automatic (Indian English if available)</option>' + opts.map(o => `<option value="${esc(o.value)}"${o.value === mine ? ' selected' : ''}>${esc(o.label)}</option>`).join('')
    : '<option value="">No English voice found</option>';
  sel.disabled = !opts.length;
  document.querySelectorAll('#voicePanel [data-rate]').forEach(b =>
    b.classList.toggle('on', Number(b.dataset.rate) === prefs.rate));
  document.getElementById('voicePhone').hidden = !Speech.native;
  document.getElementById('voiceHint').textContent = !Speech.able ? 'This browser cannot speak. Open ARC in Chrome or Edge.'
    : !opts.length ? (Speech.native ? 'Your phone has no English voice ready. Open Phone voice settings, choose Speech Services by Google and install English (India).' : 'No English voice is ready in this browser yet.')
    : Speech.hasIndian() ? (Speech.hasGood() ? '\u2605 marks the most natural voices.' : 'Choose a voice to hear the current sentence again in it.')
    : Speech.native ? 'No Indian English voice is installed. Add English (India) in Phone voice settings.'
    : 'No Indian English voice is installed in this browser. Microsoft Edge includes Neerja and Prabhat, natural Indian English voices, for free.';
}
const resay = () => { voiceChanged = true; Speech.stop(); };      // the brief repeats its current sentence
document.getElementById('voicePhone').addEventListener('click', () => Speech.settings());
document.addEventListener('visibilitychange', () => { if (!document.hidden && briefEl.classList.contains('open')) populateVoicePanel(); });

document.getElementById('prefVoice').addEventListener('click', () => {
  document.getElementById('voicePanel').classList.toggle('open');
});
document.getElementById('voiceSel').addEventListener('change', e => {
  Speech.choose(e.target.value); resay();
});
document.getElementById('voicePanel').addEventListener('click', e => {
  const b = e.target.closest('[data-rate]'); if (!b) return;
  prefs.rate = Number(b.dataset.rate); savePrefs(); populateVoicePanel(); resay();
});
document.getElementById('prefWeather').addEventListener('click', () => {
  prefs.weather = !prefs.weather; savePrefs(); renderPrefChips();
});
document.getElementById('prefHerp').addEventListener('click', () => {
  prefs.herp = !prefs.herp; savePrefs(); renderPrefChips();
});
document.getElementById('prefNews').addEventListener('click', () => {
  prefs.news = !prefs.news; savePrefs(); renderPrefChips();
});
document.getElementById('briefSkip').addEventListener('click', () => {
  skipRequested = true;
  Speech.stop();
});
document.getElementById('briefEnd').addEventListener('click', () => endBrief());
