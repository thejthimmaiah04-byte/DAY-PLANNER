/* ================= Inline modal ================= */
const arcModalBg = document.getElementById('arcModalBg');
const arcModalMsg = document.getElementById('arcModalMsg');
const arcModalInput = document.getElementById('arcModalInput');
const arcModalBtns = document.getElementById('arcModalBtns');

function arcModal({ message, input = false, placeholder = '', buttons }) {
  return new Promise(resolve => {
    arcModalMsg.textContent = message;
    arcModalInput.style.display = input ? '' : 'none';
    arcModalInput.value = '';
    arcModalInput.placeholder = placeholder;
    arcModalBtns.innerHTML = '';
    buttons.forEach(({ label, type = 'secondary', value }) => {
      const btn = document.createElement('button');
      btn.textContent = label;
      btn.className = 'arc-modal-btn ' + type;
      btn.addEventListener('click', () => {
        arcModalBg.classList.remove('open');
        resolve(input ? (value !== undefined ? value : arcModalInput.value.trim()) : value);
      });
      arcModalBtns.appendChild(btn);
    });
    arcModalBg.classList.add('open');
    if (input) setTimeout(() => arcModalInput.focus(), 60);
  });
}

/* ================= Undo ================= */
const snackEl = document.getElementById('snack');
let snackTimer = null, snackAction = null;
function showUndo(msg, undoFn, ms) {
  document.getElementById('snackMsg').textContent = msg;
  snackAction = undoFn;
  snackEl.classList.add('open');
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => snackEl.classList.remove('open'), ms || 5000);
}
document.getElementById('snackUndo').addEventListener('click', () => {
  if (snackAction) snackAction();
  snackAction = null;
  snackEl.classList.remove('open');
});
/* Undo puts back only what this action changed, so a sync that arrives in between is kept */
function withUndo(label, mutate) {
  const flat = () => new Map(tasks.map(t => [t.id, JSON.stringify(t)]));
  const before = flat(); mutate(); const after = flat();
  const added = [...after.keys()].filter(id => !before.has(id));
  const removed = [...before].filter(([id]) => !after.has(id)).map(([, j]) => JSON.parse(j));
  const changed = [...after].filter(([id, j]) => before.has(id) && before.get(id) !== j).map(([id, j]) => {
    const a = JSON.parse(before.get(id)), b = JSON.parse(j);
    return { id, a, keys: [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])) };
  });
  save(); render();
  showUndo(label, () => {
    tasks = tasks.filter(t => !added.includes(t.id));
    for (const c of changed) {
      const t = tasks.find(x => x.id === c.id); if (!t) continue;
      c.keys.forEach(k => { if (k in c.a) t[k] = c.a[k]; else delete t[k]; });
    }
    removed.forEach(t => { if (!tasks.some(x => x.id === t.id)) tasks.push(t); });
    save(); render();
  });
}

function toggleTask(id) {
  const t = tasks.find(x => x.id === id);
  if (!t) return;
  withUndo(t.done ? 'Marked "' + t.title + '" not done' : 'Completed "' + t.title + '"', () => setDone(t, !t.done));
  noteCanUndo(t.id);
}
/* Pending / In Progress / Completed */
function applyStatus(t, st) {
  if (t.done !== (st === 'Completed')) setDone(t, st === 'Completed');
  t.inProgress = st === 'In Progress'; t.planned = st === 'Planned';
  t.updatedAt = Date.now();
}
function setStatus(id, st) {
  const t = tasks.find(x => x.id === id);
  if (!t || taskStatus(t) === st) return;
  withUndo(st === 'Completed' ? 'Completed "' + t.title + '"' : '"' + t.title + '" is now ' + st.toLowerCase(), () => applyStatus(t, st));
  noteCanUndo(t.id);
}
const nextStatus = t => ({ 'Planned': 'In Progress', 'Pending': 'In Progress', 'In Progress': 'Completed', 'Completed': 'Pending' })[taskStatus(t)];
function setDone(t, done) {
    t.done = done;
    if (done) t.inProgress = false;
    t.planned = false;
    if (done) askNote(t.id); else dropNote(t.id);
    t.completedAt = t.done ? Date.now() : null;
    t.updatedAt = Date.now();
    // Repeating task completed → queue the next occurrence (once)
    if (t.done && t.repeat && (t.due || t.planner) && !t.nextSpawned) {
      const due = nextRepeat(t);                 // late: continues from today, not from the backlog
      if (due) {
        const id2 = uid();
        // Recalculate reminderDate to preserve the same day-offset relative to new due
        let newReminderDate = null;
        if (t.reminderDate && t.due) {
          const offsetDays = Math.round(
            (new Date(t.reminderDate + 'T00:00:00') - new Date(t.due + 'T00:00:00')) / 86400000
          );
          newReminderDate = offsetDays !== 0 ? offsetDate(due, offsetDays) : null;
        }
        tasks.push({ ...t, id: id2, seriesId: t.seriesId || t.id,
                     ...(t.planner ? { planner: id2, plannerNew: true } : {}), inProgress: false,
                     due, done: false, completedAt: null, notifiedAt: null,
                     nextSpawned: false, createdAt: Date.now(),
                     reminderDate: newReminderDate });
        t.nextSpawned = true;
      }
    }
}

/* ---- What Now? ---- */
function whatNow() {
  const plan = planDay(todayStr());
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const cur = plan.blocks.find(b => !b.lunch && b.fixed && b.start <= nowMin && b.end > nowMin && !b.task.done);
  if (cur) {
    arcModal({ message: `Focus on: "${cur.task.title}"\n${fmtTime(Math.floor(cur.start/60),cur.start%60)} – ${fmtTime(Math.floor(cur.end/60),cur.end%60)}`, buttons:[{label:'Got it',type:'primary',value:null}] });
    return;
  }
  const next = plan.blocks.find(b => !b.lunch && b.fixed && b.start > nowMin && !b.task.done);
  if (next) {
    const gap = next.start - nowMin;
    arcModal({ message: `Next: "${next.task.title}" at ${fmtTime(Math.floor(next.start/60),next.start%60)}.\nYou have ${gap} min — take a break or do a quick task.`, buttons:[{label:'Got it',type:'primary',value:null}] });
    return;
  }
  if (plan.overflow.length) {
    arcModal({ message: `"${plan.overflow[0].title}" didn't fit today's schedule. Consider rescheduling or dropping it.`, buttons:[{label:'Got it',type:'primary',value:null}] });
    return;
  }
  arcModal({ message: plan.completed.length ? `All done for today. Great work.` : `Nothing planned. Tap + to add your first task.`, buttons:[{label:'Nice',type:'primary',value:null}] });
}

/* ---- Search ---- */
function openSearch() {
  const ov = document.getElementById('searchOverlay');
  ov.classList.add('open');
  setTimeout(() => document.getElementById('searchInput').focus(), 100);
}
function closeSearch() {
  document.getElementById('searchOverlay').classList.remove('open');
  document.getElementById('searchInput').value = '';
  document.getElementById('searchResults').innerHTML = '';
}

/* ---- Quick reschedule ---- */
let qsTaskId = null, qsLongTimer = null;

function showQuickSched(taskId, top, left) {
  qsTaskId = taskId;
  const el = document.getElementById('quickSched');
  el.style.display = 'flex';
  const maxTop = window.innerHeight - 200;
  el.style.top = Math.min(top, maxTop) + 'px';
  el.style.left = Math.max(10, Math.min(left, window.innerWidth - 180)) + 'px';
}
function hideQuickSched() {
  document.getElementById('quickSched').style.display = 'none';
  qsTaskId = null;
}

/* ================= Global events ================= */
document.getElementById('view').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const inp = e.target.closest('.rp-add-input');
  if (inp) { e.preventDefault(); rpAddItem(inp.dataset.rpadd, inp.dataset.rpitem, inp); }
});

/* ================= Meeting overlay click handler ================= */
document.getElementById('meeting').addEventListener('click', e => {
  if (e.target.closest('#meetingCloseBtn')) { if (!meetingBack()) closeMeeting(); return; }

  // Meeting mode toggle
  const modeBtn = e.target.closest('.meeting-toggle-btn');
  if (modeBtn) { meetingMode = modeBtn.dataset.mode; meetingExpandedId = null; renderMeeting(); return; }

  if (!e.target.closest('#meetingBody')) return;

  // Toggle work task done
  const mtToggle = e.target.closest('[data-mttoggle]');
  if (mtToggle) { toggleTask(mtToggle.dataset.mttoggle); renderMeeting(); return; }

  // Expand/collapse work task subtasks
  const mtExp = e.target.closest('[data-mtexp]');
  if (mtExp) {
    meetingExpandedId = meetingExpandedId === mtExp.dataset.mtexp ? null : mtExp.dataset.mtexp;
    renderMeeting(); return;
  }

  // Toggle feedback panel
  const mtFb = e.target.closest('[data-mtfb]');
  if (mtFb) {
    meetingFeedbackId = meetingFeedbackId === mtFb.dataset.mtfb ? null : mtFb.dataset.mtfb;
    renderMeeting();
    if (meetingFeedbackId) {
      const inp = document.getElementById('fbInput_' + meetingFeedbackId);
      if (inp) { inp.focus(); inp.selectionStart = inp.selectionEnd = inp.value.length; }
    }
    return;
  }

  // Save feedback
  const mtFbSave = e.target.closest('[data-mtfeedbacksave]');
  if (mtFbSave) {
    const t = tasks.find(x => x.id === mtFbSave.dataset.mtfeedbacksave);
    if (t) {
      const inp = document.getElementById('fbInput_' + t.id);
      t.meetingNote = inp ? inp.value.trim() : '';
      save();
    }
    meetingFeedbackId = null;
    renderMeeting(); return;
  }

  // Delete work task
  const mtDel = e.target.closest('[data-mtdel]');
  if (mtDel) {
    withUndo('Deleted task', () => { tasks = tasks.filter(x => x.id !== mtDel.dataset.mtdel); });
    renderMeeting(); return;
  }

  // Tick subtask on a work task
  const mtSub = e.target.closest('[data-mtsub]');
  if (mtSub) {
    const t = tasks.find(x => x.id === mtSub.dataset.mtsub);
    if (t && t.subs) { t.subs[Number(mtSub.dataset.idx)].done = !t.subs[Number(mtSub.dataset.idx)].done; save(); }
    renderMeeting(); return;
  }

  // Delete subtask on a work task
  const mtDelSub = e.target.closest('[data-mtdelsub]');
  if (mtDelSub) {
    const t = tasks.find(x => x.id === mtDelSub.dataset.mtdelsub);
    if (t && t.subs) { t.subs.splice(Number(mtDelSub.dataset.idx), 1); save(); }
    renderMeeting(); return;
  }

  // Add work task via + button
  const mtAddGo = e.target.closest('[data-mtaddgo]');
  if (mtAddGo) {
    const inp = document.getElementById('mtAddWork');
    if (inp) mtAddWorkTask(inp); return;
  }

  // Expand/collapse research project in meeting
  const mtProjExp = e.target.closest('[data-mtprojexp]');
  if (mtProjExp) {
    meetingExpandedId = meetingExpandedId === mtProjExp.dataset.mtprojexp ? null : mtProjExp.dataset.mtprojexp;
    renderMeeting(); return;
  }

  // Add research task via + button in meeting
  const mtRpAddGo = e.target.closest('[data-mtrpaddgo]');
  if (mtRpAddGo) {
    const inp = document.querySelector(`[data-mtrpadd="${mtRpAddGo.dataset.mtrpaddgo}"]`);
    if (inp) mtAddRpTask(mtRpAddGo.dataset.mtrpaddgo, inp); return;
  }

  // Research task tick (from meeting body)
  const rpTick = e.target.closest('[data-rptick]');
  if (rpTick) {
    rpToggleItem(rpTick.dataset.rptick, rpTick.dataset.rpitem, rpTick.dataset.rpitemid);
    renderMeeting(); return;
  }

  // Research task delete (from meeting body)
  const rpDelM = e.target.closest('[data-rpdel]');
  if (rpDelM) {
    rpDeleteItem(rpDelM.dataset.rpdel, rpDelM.dataset.rpitem, rpDelM.dataset.rpitemid);
    renderMeeting(); return;
  }

  // Edit task from meeting
  const editBtn = e.target.closest('[data-edit]');
  if (editBtn) { openEditor(tasks.find(x => x.id === editBtn.dataset.edit)); return; }
});

let lastSwipeAt = 0;
document.getElementById('view').addEventListener('click', e => {
  if (Date.now() - lastSwipeAt < 400) return;
  if (e.target.closest('#micBtn')) { if (!vcEl.classList.contains('open')) openVoice(); return; }
  if (e.target.closest('#briefBtn')) { startBrief(); return; }
  if (e.target.closest('#alarmBtn')) { openAlarmSettings(); return; }
  if (e.target.closest('#triMore')) { triageOpen = !triageOpen; render(); return; }
  if (e.target.closest('#meetingBtn')) { openMeeting(); return; }
  if (e.target.closest('#whatNowBtn')) { whatNow(); return; }
  if (e.target.closest('#searchBtn')) { openSearch(); return; }

  // Research: rename project title (inline)
  const rpRename = e.target.closest('[data-rprename]');
  if (rpRename) {
    e.stopPropagation();
    const projId = rpRename.dataset.rprename;
    const proj = research.find(p => p.id === projId); if (!proj) return;
    const inp = document.createElement('input');
    inp.type = 'text'; inp.value = proj.title;
    inp.className = 'rp-rename-input';
    rpRename.replaceWith(inp); inp.focus(); inp.select();
    const commit = () => {
      const val = inp.value.trim();
      if (val) { proj.title = val; saveResearch(); }
      expandedProjectId = projId; renderResearch();
    };
    inp.addEventListener('blur', commit);
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
      if (ev.key === 'Escape') { expandedProjectId = projId; renderResearch(); }
    });
    return;
  }

  // Research task expand/collapse (notes + dates)
  const rpTaskExp = e.target.closest('[data-rptaskexp]');
  if (rpTaskExp) {
    e.stopPropagation();
    const id = rpTaskExp.dataset.rptaskexp;
    expandedRpTaskId = expandedRpTaskId === id ? null : id;
    renderResearch(); return;
  }

  // Research screen: expand/collapse — only fire when clicking the header, not the body
  const rpOpen = e.target.closest('.rp-tile-head[data-rpopen]');
  if (rpOpen && !e.target.closest('[data-rprename]')) {
    const id = rpOpen.dataset.rpopen;
    expandedProjectId = expandedProjectId === id ? null : id;
    renderResearch(); return;
  }

  // Research: tick individual day dot on multi-day task
  const rpDayTick = e.target.closest('[data-rpdaytick]');
  if (rpDayTick) {
    const proj = research.find(p => p.id === rpDayTick.dataset.rpdaytick);
    const task = proj && proj.tasks.find(t => t.id === rpDayTick.dataset.rpdaytickid);
    if (task) {
      if (!Array.isArray(task.completedDays)) task.completedDays = [];
      const date = rpDayTick.dataset.rpdaytickdate;
      const idx = task.completedDays.indexOf(date);
      if (idx === -1) task.completedDays.push(date); else task.completedDays.splice(idx, 1);
      saveResearch(); renderToday();
    }
    return;
  }

  // Research: tick task/target
  const rpCheck = e.target.closest('[data-rptick]');
  if (rpCheck) {
    rpToggleItem(rpCheck.dataset.rptick, rpCheck.dataset.rpitem, rpCheck.dataset.rpitemid); return;
  }

  // Research: delete item
  const rpDel = e.target.closest('[data-rpdel]');
  if (rpDel) {
    rpDeleteItem(rpDel.dataset.rpdel, rpDel.dataset.rpitem, rpDel.dataset.rpitemid); return;
  }

  // Research: delete project
  const rpDelProj = e.target.closest('[data-rpdelproj]');
  if (rpDelProj) {
    const projId = rpDelProj.dataset.rpdelproj;
    arcModal({
      message: 'Delete this research project? All tasks, targets and notes will be lost.',
      buttons: [
        { label: 'Cancel', type: 'secondary', value: false },
        { label: 'Delete', type: 'danger', value: true },
      ]
    }).then(ok => {
      if (!ok) return;
      research = research.filter(p => p.id !== projId);
      expandedProjectId = null; saveResearch(); renderResearch();
    });
    return;
  }

  // Research: add item via button
  const rpAddGo = e.target.closest('[data-rpaddgo]');
  if (rpAddGo) {
    const input = document.querySelector(`[data-rpadd="${rpAddGo.dataset.rpaddgo}"][data-rpitem="${rpAddGo.dataset.rpitem}"]`);
    if (input) rpAddItem(rpAddGo.dataset.rpaddgo, rpAddGo.dataset.rpitem, input); return;
  }

  // Triage buttons
  const tri = e.target.closest('[data-tri]');
  if (tri) {
    const t = tasks.find(x => x.id === tri.dataset.id);
    if (!t) return;
    if (tri.dataset.tri === 'drop') {
      withUndo('Dropped "' + t.title + '"', () => { tasks = tasks.filter(x => x.id !== t.id); });
    } else if (tri.dataset.tri === 'today') {
      withUndo('Moved to today', () => { t.due = todayStr(); });
    } else {
      const d = new Date(); d.setDate(d.getDate() + 1);
      withUndo('Moved to tomorrow', () => { t.due = toDateStr(d); });
    }
    return;
  }

  if (e.target.closest('[data-showdone]')) { doneShown += 40; document.getElementById('taskListWrap').innerHTML = taskListHTML(); return; }
  // Status chip: Pending → In Progress → Completed
  const stBtn = e.target.closest('[data-status]');
  if (stBtn) { e.stopPropagation(); const st = tasks.find(x => x.id === stBtn.dataset.status); if (st) setStatus(st.id, nextStatus(st)); return; }

  // Task completion circle
  const check = e.target.closest('[data-toggle]');
  if (check) { e.stopPropagation(); toggleTask(check.dataset.toggle); return; }

  // Edit button (pencil icon) → open full editor
  const editBtn = e.target.closest('[data-edit]');
  if (editBtn) {
    e.stopPropagation();
    openEditor(tasks.find(x => x.id === editBtn.dataset.edit));
    return;
  }

  // Inline subtask checkbox tick
  const subtick = e.target.closest('[data-subtick]');
  if (subtick) {
    e.stopPropagation();
    const t = tasks.find(x => x.id === subtick.dataset.subtick);
    if (!t || !t.subs) return;
    const idx = Number(subtick.dataset.idx);
    t.subs[idx].done = !t.subs[idx].done;
    save(); render();
    return;
  }

  // "+ Add step" button → show inline input
  const addStep = e.target.closest('[data-addstep]');
  if (addStep) {
    e.stopPropagation();
    const t = tasks.find(x => x.id === addStep.dataset.addstep);
    if (!t) return;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.placeholder = 'Step description…';
    inp.className = 'sub-inline-input';
    addStep.before(inp);
    addStep.style.display = 'none';
    inp.focus();
    const commit = () => {
      const text = inp.value.trim();
      inp.value = '';
      if (text) { if (!t.subs) t.subs = []; t.subs.push({ text, done: false }); save(); }
      render();
    };
    inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); commit(); } if (ev.key === 'Escape') render(); });
    inp.addEventListener('blur', commit);
    return;
  }

  // Task body click → expand / collapse subtasks inline
  const expand = e.target.closest('[data-expand]');
  if (expand) {
    e.stopPropagation();
    const id = expand.dataset.expand;
    expandedTaskId = expandedTaskId === id ? null : id;
    render();
    return;
  }

  // Anywhere else on a card opens the task
  const row = e.target.closest('.task-row[data-id]');
  if (row && !e.target.closest('.sub-inline-list, input')) { const t = tasks.find(x => x.id === row.dataset.id); if (t) openEditor(t); return; }
});

/* Swipe right on a task row to complete it */
let swipeStart = null;
view.addEventListener('pointerdown', e => {
  const row = e.target.closest('.task-row');
  swipeStart = row ? { x: e.clientX, y: e.clientY, id: row.dataset.id } : null;
});
view.addEventListener('pointerup', e => {
  if (!swipeStart) return;
  const dx = e.clientX - swipeStart.x, dy = Math.abs(e.clientY - swipeStart.y);
  if (dx > 70 && dy < 40) { lastSwipeAt = Date.now(); toggleTask(swipeStart.id); }
  swipeStart = null;
});

document.getElementById('fab').addEventListener('click', () => {
  if (window._fabLong) { window._fabLong = false; return; }
  if (screen === 'research') openResearchEditor();
  else if (screen === 'feedback') openFeedbackEditor();
  else openEditor(null);
});

/* ---- Data safety: ask the browser to keep our storage, remind about backups ---- */
(async function dataSafety() {
  try { if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch (e) { logErr(e); }
  setTimeout(() => {
    const last = localStorage.getItem('arc.lastBackup');
    const nudged = localStorage.getItem('arc.backupNudge');
    const age = last ? Math.round((Date.now() - new Date(last + 'T00:00:00')) / 86400000) : 99;
    if (tasks.length >= 5 && age >= 7 && nudged !== todayStr()) {
      localStorage.setItem('arc.backupNudge', todayStr());
      showUndo(last ? 'It has been ' + age + ' days since your last backup.' : 'Keep a backup file of your data?', null);
      document.getElementById('snackUndo').textContent = 'Back up';
      snackAction = () => { exportBackup(); document.getElementById('snackUndo').textContent = 'Undo'; };
      setTimeout(() => { document.getElementById('snackUndo').textContent = 'Undo'; }, 5200);
    }
  }, 6000);
})();

/* ================= Navigation ================= */
const NAV = [
  { id: 'today',    label: 'Today',    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/></svg>' },
  { id: 'tasks',    label: 'Tasks',    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6.5h9M4 12h9M4 17.5h9M16.5 6.5l1.7 1.7 3.3-3.4M16.5 12l1.7 1.7 3.3-3.4M16.5 17.5l1.7 1.7 3.3-3.4"/></svg>' },
  { id: 'calendar', label: 'Calendar', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="5" width="17" height="16" rx="3"/><path d="M3.5 10h17M8 2.8v4M16 2.8v4"/></svg>' },
  { id: 'stats',    label: 'Progress', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20V13M10 20V4M16 20v-9M21 20H3"/></svg>' },
  { id: 'more',     label: 'More',     icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/></svg>' },
];
const nav = document.getElementById('nav');
nav.innerHTML = NAV.map(n =>
  `<button type="button" class="nav-item ${screen===n.id?'on':''}" data-s="${n.id}">${n.icon}<span>${n.label}</span></button>`).join('');
/* Tick circles are drawn as divs: make them reachable and usable from a keyboard or screen reader */
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[role=checkbox]:not(input), [role=button]:not(button)')) { e.preventDefault(); e.target.click(); }
});
const MORE_SCREENS = ['vision', 'research', 'feedback'];
function syncNav() {
  nav.querySelectorAll('.nav-item').forEach(el => {
    const on = el.dataset.s === screen || (el.dataset.s === 'more' && MORE_SCREENS.includes(screen));
    el.classList.toggle('on', on);
    if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
  });
  document.getElementById('fab').style.display = screen === 'stats' ? 'none' : 'flex';
}
nav.addEventListener('click', e => {
  const item = e.target.closest('.nav-item'); if (!item) return;
  if (item.dataset.s === 'more') { openMore(); return; }
  screen = item.dataset.s;
  syncNav();
  if (screen !== 'research') expandedProjectId = null;
  render();
});

/* Screens you do not use stay out of the way; their data is kept. Switches: More → My day and screens */
function featOn(k) {
  const s = prefs.show && prefs.show[k];
  if (typeof s === 'boolean') return s;
  if (k === 'notes') return true;
  return k === 'vision' ? !!(vision.statement || vision.milestones.length) : k === 'feedback' ? feedbackEntries.length > 0 : false;
}
function openMyDay() {
  history.pushState({ modal: 'editor', layer: 2 }, '', location.href);
  const h = Object.assign({}, HOURS, prefs.hours);
  const time = (k, l) => `<div class="al-row"><div class="al-label"><b>${l}</b></div><input type="time" data-hour="${k}" value="${h[k]}" aria-label="${l}"></div>`;
  const sw = (k, l, d) => `<div class="al-row"><div class="al-label"><b>${l}</b><span>${d}</span></div><label class="toggle"><input type="checkbox" data-feat="${k}" ${featOn(k) ? 'checked' : ''} aria-label="${l}"><span class="tk"></span></label></div>`;
  sheet.innerHTML = `<div class="sheet-handle"></div>
    <div class="sheet-head"><div class="sheet-title">My day and screens</div><button type="button" class="icon-btn" id="mdClose" style="color:var(--ivory-dim)" aria-label="Close">✕</button></div>
    <p class="al-note">ARC fits tasks without a set time into these hours.</p>
    ${time('day', 'Day starts')}${time('work', 'Work starts')}${time('lunch', 'Lunch (1 hour)')}${time('end', 'Work ends')}${time('night', 'Day ends')}
    <div id="mdMsg" class="al-note" role="status" style="min-height:20px"></div>
    <div class="field-label">Show these screens</div>
    ${sw('vision', 'Vision', 'Your two-year direction')}${sw('feedback', 'Feedback', 'Notes about the app')}${sw('meeting', 'Live meeting list', 'Work and research list inside Meeting')}
    <div class="field-label">Reports</div>
    ${sw('notes', 'Ask for a note', 'After each completed task, for your meeting report')}`;
  sheet.querySelector('#mdClose').addEventListener('click', () => closeEditor());
  sheet.querySelectorAll('[data-hour]').forEach(i => i.addEventListener('change', () => {
    const was = prefs.hours; prefs.hours = Object.assign({}, h, { [i.dataset.hour]: i.value });
    if (applyHours()) { h[i.dataset.hour] = i.value; savePrefs(); render(); sheet.querySelector('#mdMsg').textContent = 'Saved'; }
    else { prefs.hours = was; i.value = h[i.dataset.hour]; sheet.querySelector('#mdMsg').textContent = 'These times must run in order: day starts, work starts, work ends, day ends.'; }
  }));
  sheet.querySelectorAll('[data-feat]').forEach(i => i.addEventListener('change', () => { prefs.show = Object.assign({}, prefs.show, { [i.dataset.feat]: i.checked }); savePrefs(); render(); }));
  overlay.classList.add('open'); sheet.classList.add('open');
}
/* Unfinished tasks and notes from the retired ARC backup, only when asked for */
function restoreOldTasks() {
  const old = safeJSON('arc.old', {}), get = (k, d) => { try { return JSON.parse(old[k]) || d; } catch { return d; } };
  const list = get('meridian.tasks', []).filter(t => !t.done && !tasks.some(x => x.id === t.id));
  arcModal({ message: 'Bring back ' + list.length + ' unfinished task' + (list.length === 1 ? '' : 's') + ' and your research notes from the previous ARC sheet?',
    buttons: [{ label: 'Not now', type: 'secondary', value: false }, { label: 'Bring back', type: 'primary', value: true }] }).then(ok => {
    if (!ok) return;
    tasks.push(...list.map(t => Object.assign({}, t, { planner: undefined, plannerNew: undefined })));
    const r = get('arc.research', []); if (r.length) { research = unionById(r, research); saveResearch(); }
    localStorage.removeItem('arc.old'); save(); render();
  });
}
function openProblemLog() {
  const list = safeJSON('arc.errors', []);
  const text = list.slice(-8).reverse().map(x => new Date(x.t).toLocaleString() + (x.n ? ' ×' + x.n : '') + '\n' + x.m.split('\n')[0]).join('\n\n');
  arcModal({ message: text, buttons: [{ label: 'Clear log', type: 'danger', value: 'clear' }, { label: 'Close', type: 'primary', value: null }] })
    .then(v => { if (v === 'clear') localStorage.removeItem('arc.errors'); });
}

function openMore() {
  history.pushState({ modal: 'editor', layer: 2 }, '', location.href);
  const ic = d => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  const row = (id, icon, label, sub) => '<button type="button" class="more-row" data-more="' + id + '">' + ic(icon) + '<span>' + label + (sub ? '<small>' + sub + '</small>' : '') + '</span></button>';
  sheet.innerHTML = '<div class="sheet-handle"></div>' +
    '<div class="sheet-head"><div class="sheet-title">More</div><button type="button" class="icon-btn" id="moreClose" style="color:var(--ivory-dim)" aria-label="Close">✕</button></div>' +
    (featOn('vision') ? row('vision', '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>', 'Vision', 'Your two-year direction') : '') +
    row('meeting', '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8M8 12V9M12 12V7M16 12v-2"/>', 'Meeting', 'Weekly, monthly and year reports') +
    row('research', '<circle cx="11" cy="11" r="6"/><path d="M20 20l-3.5-3.5"/>', 'Research', 'Projects, snakes and venom') +
    (featOn('feedback') ? row('feedback', '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>', 'Feedback', 'Notes about the app') : '') +
    '<div class="more-sep">Settings</div>' +
    row('myday', '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 'My day and screens', 'Working hours, what to show') +
    row('alarms', '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>', 'Alarms', 'Morning and evening briefs') +
    row('planner', '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 4v16"/>', 'PLANNER sheet', esc(plStatusText())) +
    row('keys', '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', 'Voice and Google Tasks', 'Where tasks go, private key') +
    '<div class="more-sep">Your data</div>' +
    row('cloud', '<path d="M7 18a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 11.4 1.5A3.8 3.8 0 0 1 17.5 18z"/>', 'Online backup', esc(cloudText())) +
    row('backup', '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>', 'Save a backup file', lastBackupText()) +
    row('restore', '<path d="M12 21V9M7 14l5-5 5 5M4 4h16"/>', 'Restore from backup', 'Replaces what is on this phone') +
    (localStorage.getItem('arc.old') ? row('old', '<path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5"/>', 'Bring back old tasks', 'From the previous ARC sheet') : '') +
    (safeJSON('arc.errors', []).length ? row('log', '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v5M12 16v.01"/>', 'Problem log', 'Recent errors, for fixing issues') : '');
  sheet.querySelector('#moreClose').addEventListener('click', () => closeEditor());
  sheet.querySelectorAll('[data-more]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.more;
    if (MORE_SCREENS.includes(k)) {            // swap the sheet's history entry for a screen entry
      overlay.classList.remove('open'); sheet.classList.remove('open');
      history.replaceState({ screen: k, layer: 1 }, '', location.href);
      screen = k; syncNav(); if (k !== 'research') expandedProjectId = null; render(); return;
    }
    closeEditor();
    setTimeout(() => {
      if (k === 'alarms') openAlarmSettings();
      else if (k === 'myday') openMyDay();
      else if (k === 'log') openProblemLog();
      else if (k === 'old') restoreOldTasks();
      else if (k === 'cloud') cloudSync().then(() => showUndo('Online backup: ' + cloudText(), null));
      else if (k === 'planner') openPlannerSettings();
      else if (k === 'keys') openGTSettings();
      else if (k === 'backup') exportBackup();
      if (['alarms', 'myday', 'log', 'planner', 'keys'].includes(k)) moreChild = sheet.querySelector('.sheet-title');   // Back returns to More
      if (k === 'meeting') openMeeting();
      else if (k === 'restore') { const f = document.createElement('input'); f.type = 'file'; f.accept = 'application/json,.json'; f.onchange = importBackup; f.click(); }
    }, 350);
  }));
  overlay.classList.add('open'); sheet.classList.add('open');
}

// Reduce nav label size when 7+ items fit

/* Pages visited since Today, for the Android Back button. Today is home, so arriving there clears it. */
let backTrail = [], moreChild = null;
function trailVisit(from, to) {
  if (!from || from === to) return;
  if (to === 'today') { backTrail = []; return; }
  const seen = backTrail.indexOf(to);
  if (seen >= 0) backTrail.length = seen; else backTrail.push(from);
}

let _lastRendered = null;
function render() {
  try {
    if (_lastRendered !== screen) {
      trailVisit(_lastRendered, screen);
      _lastRendered = screen;
      const vv = document.getElementById('view');
      if (vv) { vv.classList.remove('view-in'); void vv.offsetWidth; vv.classList.add('view-in'); }
    }
    if (screen === 'today') renderToday();
    else if (screen === 'tasks') renderTasks();
    else if (screen === 'calendar') renderCalendar();
    else if (screen === 'vision') renderVision();
    else if (screen === 'research') renderResearch();
    else if (screen === 'feedback') renderFeedback();
    else renderStats();
    // Mark view as successfully rendered so global onerror won't overwrite it
    const v = document.getElementById('view');
    if (v) v.dataset.hasContent = '1';
  } catch (err) {
    const v = document.getElementById('view');
    if (v) {
      v.dataset.hasContent = '1';
      v.innerHTML = `<div style="padding:20px 16px">
        <div style="font-size:15px;font-weight:700;color:var(--gold);margin-bottom:12px">Render error — please report this</div>
        <pre style="font-size:11px;color:var(--ivory-faint);white-space:pre-wrap;word-break:break-all">${esc(String(err?.stack || err))}</pre>
        <button onclick="render()" style="margin-top:12px;padding:8px 16px;background:var(--gold);color:var(--on-gold);border:none;border-radius:8px;font-weight:600;cursor:pointer">Retry</button>
      </div>`;
    }
    console.error('render() crashed:', err);
  }
}
