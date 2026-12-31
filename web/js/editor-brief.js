/* ================= Editor sheet ================= */
const overlay = document.getElementById('overlay');
const sheet = document.getElementById('sheet');

function openEditor(task) { drawEditor(task); }
/* One form, two layouts: tasks of the PLANNER sheet follow the columns and choices of its TASKS tab */
function drawEditor(task, draft) {
  editingId = task ? task.id : null;
  const t = task || Object.assign({
    title: '', notes: '', category: screen === 'vision' ? 'VISION' : 'WORK', priority: 'MEDIUM',
    due: screen === 'calendar' ? selectedDate : todayStr(),
    reminder: null, reminderDate: null, estimate: 30, repeat: '', fixedTime: null, startDate: null, subs: [], milestoneId: null
  }, draft);
  const pl = task ? !!task.planner : plReady() && (draft && 'pl' in draft ? draft.pl : t.category === 'WORK');
  const e = plExt(t);
  if (task && plV < 2) PL_EXT.forEach(k => { if (t[k] === undefined) e[k] = ''; });   // not read from the sheet yet: do not guess
  if (!task && !draft && screen === 'tasks' && levelFilter) {
    if (levelFilter === 'Meeting') e.type = 'Meeting'; else e.level = levelFilter;
    if (e.level !== 'Week') t.due = '';
  }
  const opts = (id, label, list, val, optional) => `
    <div class="field-label">${label}</div>
    <div class="chip-row" id="${id}"${optional ? ' data-optional' : ''}>
      ${list.map(v => `<button type="button" class="chip ${v === val ? 'on' : ''}" data-v="${v}">${v}</button>`).join('')}
    </div>`;
  const P = {
  title: `
    <input type="text" id="fTitle" placeholder="What needs to be done?" value="${esc(t.title)}" maxlength="120">`,
  notes: `
    <textarea id="fNotes" aria-label="Notes" placeholder="${pl ? 'Remarks / Discussion' : 'Notes (optional)'}">${esc(t.notes || '')}</textarea>`,
  status: `
    <div class="field-label">Status</div>
    <div class="chip-row" id="fStatus">
      ${[...(pl ? ['Planned'] : []), 'Pending', 'In Progress', 'Completed'].map(s => `<button type="button" class="chip ${taskStatus(t) === s ? 'on' : ''}" data-v="${s}">${s}</button>`).join('')}
    </div>`,
  cat: `
    <div class="field-label">Category</div>
    <div class="chip-row" id="fCat">
      ${CATEGORIES.map(c => `<button type="button" class="chip ${t.category===c.id?'on':''}" data-v="${c.id}">${c.label}</button>`).join('')}
    </div>

    <div id="fMsWrap" style="display:${t.category === 'VISION' && vision.milestones.length ? '' : 'none'}">
      <div class="field-label">Milestone</div>
      <select id="fMs" class="msel">
        <option value="">No milestone</option>
        ${vision.milestones.map(ms =>
          `<option value="${ms.id}" ${t.milestoneId === ms.id ? 'selected' : ''}>${esc(ms.title)}</option>`).join('')}
      </select>
    </div>`,
  pri: `
    <div class="field-label">${pl ? 'Attention' : 'Priority'}</div>
    <div class="chip-row" id="fPri">
      ${(pl ? PL_ATTENTION.map(([id, label]) => ({ id, label })) : PRIORITIES).map(p => `<button type="button" class="chip ${t.priority===p.id?'on':''}" data-v="${p.id}">${p.label}</button>`).join('')}
    </div>`,
  est: `
    <div class="field-label">Estimated time</div>
    <div class="chip-row" id="fEst">
      ${[15,30,45,60,90,120].map(m => `<button type="button" class="chip ${t.estimate===m?'on':''}" data-v="${m}">${m>=60 ? Math.floor(m/60)+'h'+(m%60? ' '+(m%60)+'m':'') : m+'m'}</button>`).join('')}
    </div>`,
  start: `
    <div class="field-label">Start date <span style="font-size:11px;color:var(--ivory-dim);font-weight:400">optional — for multi-day events</span></div>
    <div class="row">
      <input type="date" id="fStart" value="${t.startDate || ''}">
      <button type="button" class="chip" id="fClearStart" style="${t.startDate ? '' : 'display:none'}">Clear</button>
    </div>`,
  due: `
    <div class="field-label">${pl ? 'Deadline' : 'End date'}</div>
    <div class="row">
      <input type="date" id="fDue" value="${t.due || ''}">
      <button type="button" class="chip" id="fClearDue" style="${t.due ? '' : 'display:none'}">Clear</button>
    </div>`,
  fixed: `
    <div class="field-label">${pl ? 'Time' : 'Fixed start time'}</div>
    <div class="row">
      <input type="time" id="fFixed" value="${t.fixedTime || ''}">
      <button type="button" class="chip" id="fClearFixed" style="${t.fixedTime ? '' : 'display:none'}">Clear</button>
    </div>`,
  rep: `
    <div class="field-label">Repeat</div>
    <div class="chip-row" id="fRep">
      ${REPEATS.filter(r => !pl || r.id !== 'YEARLY').map(r => `<button type="button" class="chip ${(t.repeat || '')===r.id?'on':''}" data-v="${r.id}">${r.label}</button>`).join('')}
    </div>`,
  steps: `
    <div class="field-label">Steps</div>
    <div id="fSubs">
      ${(t.subs || []).map(s => `
        <div class="sub-row">
          <input type="checkbox" class="sub-check" ${s.done ? 'checked' : ''}>
          <input type="text" value="${esc(s.text)}" placeholder="Step">
          <button type="button" class="sub-del">×</button>
        </div>`).join('')}
    </div>
    <button type="button" class="chip" id="fAddSub">+ Add step</button>`,
  rem: `
    <div class="field-label">Reminder</div>
    <div class="row">
      <label class="toggle"><input type="checkbox" id="fRemOn" ${t.reminder ? 'checked' : ''}><span class="tk"></span></label>
      <input type="time" id="fRemTime" value="${t.reminder || '09:00'}" style="${t.reminder ? '' : 'visibility:hidden'}">
    </div>
    <div id="fRemDayWrap" style="${t.reminder ? '' : 'display:none'}; margin-top:10px;">
      <div class="chips" id="fRemDay">
        <div class="chip${!t.reminderDate ? ' on' : ''}" data-v="0">Due date</div>
        <div class="chip${t.reminderDate && t.due && t.reminderDate === offsetDate(t.due,-1) ? ' on' : ''}" data-v="-1">Day before</div>
        <div class="chip${t.reminderDate && t.due && t.reminderDate === offsetDate(t.due,-2) ? ' on' : ''}" data-v="-2">2 days before</div>
        <div class="chip${t.reminderDate && t.due && t.reminderDate !== offsetDate(t.due,-1) && t.reminderDate !== offsetDate(t.due,-2) ? ' on' : ''}" data-v="custom">Custom date</div>
      </div>
      <input type="date" id="fRemDate" value="${t.reminderDate || ''}" style="margin-top:8px;${t.reminderDate && t.due && t.reminderDate !== offsetDate(t.due,-1) && t.reminderDate !== offsetDate(t.due,-2) ? '' : 'display:none'}">
    </div>

    <div class="row" style="margin-top:14px">
      <label class="toggle"><input type="checkbox" id="fAlarm" ${t.alarm ? 'checked' : ''} aria-label="Ring like an alarm"><span class="tk"></span></label>
      <span style="font-size:14px;color:var(--ivory-dim)">Ring like an alarm</span>
    </div>`,
  };
  const units = [...new Set(tasks.map(x => x.unit).filter(Boolean))];
  const S = pl ? {
    level: opts('fLevel', 'Level', PL_LEVELS, e.level), type: opts('fType', 'Type', PL_TYPES, e.type),
    flags: `<div class="two-col"><div>${opts('fUrgent', 'Urgent', ['Yes', 'No'], e.urgent)}</div><div>${opts('fImportant', 'Important', ['Yes', 'No'], e.important)}</div></div>`,
    day: `<div id="fDayWrap" style="${t.repeat === 'WEEKLY' ? '' : 'display:none'}">${opts('fDay', 'Repeat day', PL_DAYS, e.repeatDay, true)}</div>`,
    qty: `<div class="two-col"><div><div class="field-label">Qty</div><input type="text" id="fQty" inputmode="decimal" value="${esc(e.qty)}" aria-label="Quantity"></div>
      <div><div class="field-label">Unit</div><input type="text" id="fUnit" list="fUnits" value="${esc(e.unit)}" placeholder="enclosures scanned" aria-label="Unit"><datalist id="fUnits">${units.map(u => `<option value="${esc(u)}">`).join('')}</datalist></div></div>`,
    source: opts('fSource', 'Source', PL_SOURCES, e.source, true),
  } : null;

  sheet.innerHTML = `
    <div class="sheet-handle"></div>
    <div class="sheet-head">
      <div class="sheet-title">${task ? 'Edit task' : 'New task'}</div>
      ${task ? '' : `<button type="button" class="ghost-btn" id="edMic" style="margin:0 0 0 auto;padding:8px 14px;width:auto;flex:none">Speak it</button>`}
      ${task ? `<button class="icon-btn" id="delBtn" title="Delete">🗑</button>` : ''}
    </div>
    ${P.title}
    ${!task && plReady() ? `<div class="row" id="fPlWrap" style="margin-top:14px">
      <label class="toggle"><input type="checkbox" id="fPlanner" ${pl ? 'checked' : ''} aria-label="Add to PLANNER sheet"><span class="tk"></span></label>
      <span style="font-size:14px;color:var(--ivory-dim)">Add to PLANNER sheet</span>
    </div>` : ''}
    ${pl ? S.level + S.type + '<div class="when-row"><div>' + P.due + '</div><div>' + P.fixed + '</div></div>' + P.pri + (task ? P.status : '') +
        '<div class="field-label">Remarks / Discussion</div>' + P.notes +
        `<details class="ed-more"${draft && draft.moreOpen ? ' open' : ''}><summary>More details: urgent, important, repeat, qty${task ? '' : ', status'}</summary>` + S.flags + (task ? '' : P.status) + P.rep + S.day + S.qty + S.source + '</details>' +
        (plV < 2 ? '<p class="al-note">Level, Type, Urgent, Important, Repeat day, Qty, Unit and Source are kept here until the newest Code.gs is in your sheet. Then they are saved there too.</p>' : '') +
        '<details class="ed-more"><summary>Only in ARC: length, steps, reminder, alarm</summary>' + P.cat + P.est + P.start + P.steps + P.rem + '</details>'
      : '<div class="when-row"><div>' + P.due + '</div><div>' + P.fixed + '</div></div>' + P.pri + (task ? P.status : '') + P.notes +
        '<details class="ed-more"><summary>More details: category, repeat, steps, reminder</summary>' + (task ? '' : P.status) + P.cat + P.est + P.start + P.rep + P.steps + P.rem + '</details>'}
    ${task && !t.done ? `<button type="button" class="ghost-btn" id="edFocus">Start a ${t.estimate || 25}-minute focus timer</button>` : ''}
    <button class="primary-btn" id="saveBtn">${task ? 'Save changes' : 'Add task'}</button>`;

  const chosen = id => { const c = sheet.querySelector('#' + id + ' .chip.on'); return c ? c.dataset.v : ''; };
  const pick = (rowId, onPick) => {
    const row = sheet.querySelector('#' + rowId);
    row.addEventListener('click', e => {
      const chip = e.target.closest('.chip'); if (!chip) return;
      const off = row.hasAttribute('data-optional') && chip.classList.contains('on');   // tap again to clear
      row.querySelectorAll('.chip').forEach(c => c.classList.remove('on'));
      if (!off) chip.classList.add('on');
      if (onPick) onPick(chip.dataset.v);
    });
  };
  pick('fCat', v => {
    sheet.querySelector('#fMsWrap').style.display =
      (v === 'VISION' && vision.milestones.length) ? '' : 'none';
  });
  pick('fStatus');
  pick('fPri'); pick('fEst');
  pick('fRep', v => { const d = sheet.querySelector('#fDayWrap'); if (d) d.style.display = v === 'WEEKLY' ? '' : 'none'; });
  let dueTouched = !!task || !!(draft && draft.dueTouched);
  if (pl) {
    ['fType', 'fUrgent', 'fImportant', 'fDay', 'fSource'].forEach(id => pick(id));
    pick('fLevel', v => {                          // a month or year goal is not due today unless you say so
      if (dueTouched) return;
      fDue.value = v === 'Week' ? (screen === 'calendar' ? selectedDate : todayStr()) : '';
      clearBtn.style.display = fDue.value ? '' : 'none';
    });
  }
  const edFocus = sheet.querySelector('#edFocus');
  if (edFocus) edFocus.addEventListener('click', () => { const x = tasks.find(y => y.id === editingId); closeEditor(); if (x) startFocus(x.id, x.estimate || 25); });
  const plToggle = sheet.querySelector('#fPlanner');
  if (plToggle) plToggle.addEventListener('change', () => {
    const d = collect(), st = d.status; delete d.status;
    drawEditor(null, { ...d, pl: plToggle.checked, dueTouched, done: st === 'Completed', inProgress: st === 'In Progress', planned: plToggle.checked && st === 'Planned' });
  });

  const fFixed = sheet.querySelector('#fFixed');
  const fClearFixed = sheet.querySelector('#fClearFixed');
  fFixed.addEventListener('input', () => { fClearFixed.style.display = fFixed.value ? '' : 'none'; });
  fClearFixed.addEventListener('click', () => { fFixed.value = ''; fClearFixed.style.display = 'none'; });

  const subsBox = sheet.querySelector('#fSubs');
  sheet.querySelector('#fAddSub').addEventListener('click', () => {
    const row = document.createElement('div');
    row.className = 'sub-row';
    row.innerHTML = `<input type="checkbox" class="sub-check">
      <input type="text" placeholder="Step">
      <button type="button" class="sub-del">×</button>`;
    subsBox.appendChild(row);
    row.querySelector('input[type=text]').focus();
  });
  subsBox.addEventListener('click', e => {
    const del = e.target.closest('.sub-del');
    if (del) del.closest('.sub-row').remove();
  });

  const fStart = sheet.querySelector('#fStart');
  const clearStart = sheet.querySelector('#fClearStart');
  fStart.addEventListener('input', () => { clearStart.style.display = fStart.value ? '' : 'none'; });
  clearStart.addEventListener('click', () => { fStart.value = ''; clearStart.style.display = 'none'; });

  const fDue = sheet.querySelector('#fDue');
  const clearBtn = sheet.querySelector('#fClearDue');
  fDue.addEventListener('input', () => { dueTouched = true; clearBtn.style.display = fDue.value ? '' : 'none'; });
  clearBtn.addEventListener('click', () => {
    fDue.value = ''; dueTouched = true; clearBtn.style.display = 'none';
    const remOn = sheet.querySelector('#fRemOn');
    remOn.checked = false; sheet.querySelector('#fRemTime').style.visibility = 'hidden';
  });

  const remOn = sheet.querySelector('#fRemOn');
  const remDayWrap = sheet.querySelector('#fRemDayWrap');
  const fRemDate = sheet.querySelector('#fRemDate');
  remOn.addEventListener('change', () => {
    sheet.querySelector('#fRemTime').style.visibility = remOn.checked ? 'visible' : 'hidden';
    remDayWrap.style.display = remOn.checked ? '' : 'none';
    if (remOn.checked) {
      if (!fDue.value) { fDue.value = todayStr(); clearBtn.style.display = ''; }
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    }
  });

  // Reminder day chips
  sheet.querySelector('#fRemDay').addEventListener('click', e => {
    const chip = e.target.closest('.chip'); if (!chip) return;
    sheet.querySelectorAll('#fRemDay .chip').forEach(c => c.classList.remove('on'));
    chip.classList.add('on');
    const v = chip.dataset.v;
    if (v === 'custom') {
      fRemDate.style.display = '';
      if (!fRemDate.value) fRemDate.value = fDue.value || todayStr();
    } else {
      fRemDate.style.display = 'none';
      if (v !== '0' && fDue.value) fRemDate.value = offsetDate(fDue.value, Number(v));
      else fRemDate.value = '';
    }
  });

  const collect = () => {
    const title = sheet.querySelector('#fTitle').value.trim();
    const category = sheet.querySelector('#fCat .chip.on').dataset.v;
    const data = {
      title,
      notes: sheet.querySelector('#fNotes').value.trim(),
      category,
      priority: sheet.querySelector('#fPri .chip.on').dataset.v,
      estimate: Number(chosen('fEst')) || t.estimate || 30,
      startDate: fStart.value && fDue.value && fStart.value < fDue.value ? fStart.value : null,
      due: fDue.value || null,
      fixedTime: fFixed.value || null,
      repeat: fDue.value || pl ? chosen('fRep') : '',
      reminder: (remOn.checked && fDue.value) ? sheet.querySelector('#fRemTime').value : null,
      alarm: sheet.querySelector('#fAlarm').checked && ((remOn.checked && !!fDue.value) || !!fFixed.value),
      reminderDate: (() => {
        if (!remOn.checked || !fDue.value) return null;
        const sel = sheet.querySelector('#fRemDay .chip.on');
        const v = sel ? sel.dataset.v : '0';
        if (v === '0') return null;
        if (v === 'custom') return fRemDate.value || null;
        return offsetDate(fDue.value, Number(v));
      })(),
      milestoneId: category === 'VISION' ? (sheet.querySelector('#fMs').value || null) : null,
      subs: [...subsBox.querySelectorAll('.sub-row')].map(r => ({
        text: r.querySelector('input[type=text]').value.trim(),
        done: r.querySelector('.sub-check').checked
      })).filter(s => s.text),
    };
    if (pl) {
      Object.assign(data, { level: chosen('fLevel'), type: chosen('fType'), urgent: chosen('fUrgent'), important: chosen('fImportant'),
        repeatDay: chosen('fDay'), qty: sheet.querySelector('#fQty').value.trim(), unit: sheet.querySelector('#fUnit').value.trim(), source: chosen('fSource') });
    }
    data.status = chosen('fStatus') || 'Pending';
    return data;
  };
  const opened = task ? collect() : null;
  sheet.querySelector('#saveBtn').addEventListener('click', () => {
    const data = collect();
    if (!data.title) { sheet.querySelector('#fTitle').focus(); return; }
    // only what was changed in this form is saved, so a change that arrived from the sheet meanwhile is kept
    if (opened) Object.keys(data).forEach(k => { if (JSON.stringify(data[k]) === JSON.stringify(opened[k])) delete data[k]; });
    const status = data.status; delete data.status;
    if (pl && plV < 2) data.extEdited = [...new Set([...(t.extEdited || []), ...PL_EXT.filter(k => k in data)])];
    if (editingId) {
      const t = tasks.find(x => x.id === editingId);
      if (!t) { closeEditor(); showUndo('That task was removed in the sheet', null); return; }
      const remark = t.notes, count = tasks.length;
      Object.assign(t, data, { notifiedAt: null, updatedAt: Date.now() });
      if (t.repeat && !t.seriesId) t.seriesId = t.id;
      if (status && taskStatus(t) !== status) applyStatus(t, status);
      if (tasks.length > count && 'notes' in data) tasks[tasks.length - 1].notes = remark || '';   // this result belongs to this one, not the next repeat
    } else {
      const id = Date.now() + Math.random().toString(16).slice(2);
      tasks.push({ id, done: false, completedAt: null, createdAt: Date.now(),
                   updatedAt: Date.now(), notifiedAt: null, nextSpawned: false,
                   seriesId: data.repeat ? id : null, ...data });
      const nt = tasks[tasks.length - 1];
      if (pl) { nt.planner = id; nt.plannerNew = true; }
      if (status !== 'Pending') applyStatus(nt, status);
    }
    if (data.notes) dropNote(editingId || tasks[tasks.length - 1].id);     // the remark was just written in this form
    save(); closeEditor(); render();
  });

  const delBtn = sheet.querySelector('#delBtn');
  if (delBtn) delBtn.addEventListener('click', () => {
    const doomed = tasks.find(x => x.id === editingId);
    closeEditor();
    withUndo('Deleted "' + (doomed ? doomed.title : 'task') + '"', () => {
      tasks = tasks.filter(x => x.id !== editingId);
    });
  });

  overlay.classList.add('open'); sheet.classList.add('open');
  if (!task && !draft) setTimeout(() => sheet.querySelector('#fTitle').focus(), 250);
  const edMic = sheet.querySelector('#edMic'); if (edMic) edMic.addEventListener('click', () => { closeEditor(); setTimeout(() => { if (!vcEl.classList.contains('open')) openVoice(); }, 320); });
}
function closeEditor() { overlay.classList.remove('open'); sheet.classList.remove('open'); }
overlay.addEventListener('click', closeEditor);

/* ================= Morning brief ================= */
const prefs = Object.assign({ weather: true, news: true, herp: true, alarmSound: true, voiceName: '', rate: 0.95 },
  safeJSON('meridian.prefs', {}));
const savePrefs = () => { storeLocal('meridian.prefs', prefs); cloudMark('prefs'); if (typeof queueNativeAlarms === 'function') queueNativeAlarms(); };

const briefEl = document.getElementById('brief');
const briefSection = document.getElementById('briefSection');
const briefText = document.getElementById('briefText');
let briefRunning = false, skipRequested = false, stopRequested = false;

function englishVoices() {
  return speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('en'));
}
const isIndian = v => v.lang.toLowerCase().replace('_','-').startsWith('en-in');
function pickVoice() {
  const voices = englishVoices();
  if (prefs.voiceName) {
    const saved = voices.find(v => v.name === prefs.voiceName);
    if (saved) return saved;
  }
  return voices.find(v => isIndian(v) && /natural|neural/i.test(v.name)) // neural Indian English
      || voices.find(v => isIndian(v))                                   // any Indian English
      || voices.find(v => /natural/i.test(v.name))     // Edge neural voices
      || voices.find(v => /neural|premium|enhanced/i.test(v.name))
      || voices.find(v => /google/i.test(v.name))      // Chrome network voices
      || voices.find(v => /online/i.test(v.name))
      || voices.find(v => v.default) || voices[0] || null;
}
// warm the voice list (loads async in some browsers)
if ('speechSynthesis' in window) {
  speechSynthesis.getVoices();
  speechSynthesis.onvoiceschanged = () => { if (typeof populateVoicePanel === 'function') populateVoicePanel(); };
}

/* Group sentences into ~220-char phrases: fewer utterance boundaries
   means fewer audible stops and a smoother, more continuous read. */
function phraseChunks(text) {
  const sentences = text.match(/[^.!?]+[.!?]+["']?|[^.!?]+$/g) || [text];
  const chunks = [];
  let cur = '';
  for (const s of sentences) {
    if (cur && (cur + s).length > 220) { chunks.push(cur.trim()); cur = s; }
    else cur += s;
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

/* Optional natural voice (Azure neural, through the user's own Apps Script). Falls back to the phone voice. */
let cloudVoiceDead = false, cloudAudio = null;
async function cloudSay(text, aborted) {
  if (!prefs.cloudVoice || cloudVoiceDead || !SHEET_URL || !sheetKey() || !navigator.onLine) return false;
  try {
    const d = await fetchJSON(keyed(SHEET_URL + (SHEET_URL.includes('?') ? '&' : '?') + 'action=speak&text=' + encodeURIComponent(text)), 12000);
    if (!d || !d.ok || !d.audio) { cloudVoiceDead = true; return false; }
    if (aborted && aborted()) return true;
    await new Promise((res, rej) => {
      const a = new Audio('data:audio/mp3;base64,' + d.audio); cloudAudio = a;
      const iv = setInterval(() => { if (aborted && aborted()) { a.pause(); clearInterval(iv); res(); } }, 150);
      a.onended = () => { clearInterval(iv); res(); };
      a.onerror = () => { clearInterval(iv); rej(new Error('audio')); };
      a.play().catch(err => { clearInterval(iv); rej(err); });
    });
    return true;
  } catch { cloudVoiceDead = true; return false; }
}
function speakText(text) {
  return new Promise(resolve => {
    if (!('speechSynthesis' in window)) {           // no TTS: give reading time
      const ms = Math.min(14000, 2500 + text.split(/\s+/).length * 300);
      const iv = setInterval(() => {
        if (skipRequested || stopRequested) { clearInterval(iv); resolve(); }
      }, 150);
      setTimeout(() => { clearInterval(iv); resolve(); }, ms);
      return;
    }
    const chunks = phraseChunks(text);
    let i = 0;
    const next = async () => {
      if (i >= chunks.length || skipRequested || stopRequested) return resolve();
      const c = chunks[i++];
      if (await cloudSay(c, () => skipRequested || stopRequested)) return next();
      const u = new SpeechSynthesisUtterance(c);
      const v = pickVoice();
      if (v) u.voice = v;
      u.rate = prefs.rate; u.pitch = 1;
      u.onend = next; u.onerror = next;
      speechSynthesis.speak(u);
    };
    next();
  });
}

const fetchJSON = (url, ms = 6000) => {
  const ctl = new AbortController();
  setTimeout(() => ctl.abort(), ms);
  return fetch(url, { signal: ctl.signal }).then(r => { if (!r.ok) throw 0; return r.json(); });
};

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject();
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, place: '' }),
      () => reject(), { timeout: 5000, maximumAge: 3600000 });
  }).catch(() =>
    fetchJSON('https://ipwho.is/').then(d => {
      if (!d.success) throw 0;
      return { lat: d.latitude, lon: d.longitude, place: d.city };
    })
  ).catch(() =>
    fetchJSON('https://ipapi.co/json/').then(d => ({ lat: d.latitude, lon: d.longitude, place: d.city }))
  );
}

const WMO = {
  0:'clear skies',1:'mostly clear skies',2:'partly cloudy skies',3:'overcast skies',
  45:'fog',48:'freezing fog',51:'light drizzle',53:'drizzle',55:'heavy drizzle',
  56:'freezing drizzle',57:'freezing drizzle',61:'light rain',63:'rain',65:'heavy rain',
  66:'freezing rain',67:'freezing rain',71:'light snow',73:'snow',75:'heavy snow',
  77:'snow grains',80:'passing showers',81:'showers',82:'heavy showers',
  85:'snow showers',86:'snow showers',95:'a thunderstorm',96:'a thunderstorm with hail',99:'a severe thunderstorm'
};

async function weatherScript() {
  const pos = await getPosition();
  const d = await fetchJSON(
    'https://api.open-meteo.com/v1/forecast?latitude=' + pos.lat + '&longitude=' + pos.lon +
    '&current=temperature_2m,apparent_temperature,weather_code' +
    '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto');
  const t = Math.round(d.current.temperature_2m);
  const feels = Math.round(d.current.apparent_temperature);
  const hi = Math.round(d.daily.temperature_2m_max[0]);
  const lo = Math.round(d.daily.temperature_2m_min[0]);
  const rain = d.daily.precipitation_probability_max ? d.daily.precipitation_probability_max[0] : null;
  const sky = WMO[d.current.weather_code] || 'mixed conditions';
  let s = (pos.place ? 'In ' + pos.place + ', it' : 'It') + ' is currently ' + t + ' degrees with ' + sky + '.';
  if (Math.abs(feels - t) >= 3) s += ' It feels more like ' + feels + '.';
  s += ' Expect a high of ' + hi + ' and a low of ' + lo + ' today.';
  const art = /^(8|11$|18)/.test(String(rain)) ? 'an' : 'a';
  if (rain != null && rain >= 50) s += ' There is ' + art + ' ' + rain + ' percent chance of rain, so an umbrella might be wise.';
  else if (rain != null && rain >= 25) s += ' ' + art.charAt(0).toUpperCase() + art.slice(1) + ' ' + rain + ' percent chance of rain — probably fine, but keep an eye on the sky.';
  return s;
}

const FEED_WORLD = 'https://feeds.bbci.co.uk/news/world/rss.xml';
/* Indian news candidates, most reliable first; The Hindu and Indian Express
   often block proxies — used when reachable. */
const FEEDS_INDIA = [
  'https://feeds.bbci.co.uk/news/world/asia/india/rss.xml',
  'https://www.thehindu.com/news/national/feeder/default.rss',
  'https://indianexpress.com/section/india/feed/'
];
async function fetchFeed(url, ms) {
  const ctl = new AbortController();
  setTimeout(() => ctl.abort(), ms);
  const r = await fetch(url, { signal: ctl.signal });
  if (!r.ok) throw 0;
  return r.text();
}
async function fetchTitles(feed) {
  const text = await proxiedText(feed);
  const xml = new DOMParser().parseFromString(text, 'text/xml');
  return [...xml.querySelectorAll('item > title')].map(n => n.textContent.trim()).filter(Boolean);
}
async function fetchTitlesAny(feeds) {
  for (const f of feeds) {
    try { const t = await fetchTitles(f); if (t.length) return t; } catch { /* next */ }
  }
  throw 0;
}
async function newsScript() {
  const [world, india] = await Promise.allSettled([fetchTitles(FEED_WORLD), fetchTitlesAny(FEEDS_INDIA)]);
  const parts = [];
  if (world.status === 'fulfilled' && world.value.length) {
    parts.push('A quick look at the world. ' +
      world.value.slice(0, 3).map((t, i) => (i + 1) + '. ' + t + '.').join(' '));
  }
  if (india.status === 'fulfilled' && india.value.length) {
    parts.push('Now, from India. ' +
      india.value.slice(0, 3).map((t, i) => (i + 1) + '. ' + t + '.').join(' '));
  }
  if (!parts.length) throw 0;
  return parts.join(' ');
}

/* ================= Snake & venom watch (herpetology) =================
   News: Google News search feeds (global + India edition), via the same CORS
   proxies the headlines use. Papers: Europe PMC's open REST API (CORS-enabled,
   no proxy needed). Results are cached so the tab and the brief work offline. */
const HERP_KEY = 'arc.herp.v1';
const HERP_TTL = 3 * 3600 * 1000;
const HERP_Q_WORLD = '("snake venom" OR antivenom OR antivenin OR snakebite OR herpetology OR "new snake species" OR "venomous snake") -India when:30d';
const HERP_Q_INDIA = '(snakebite OR antivenom OR "snake venom" OR herpetology OR "snake species" OR cobra OR viper OR krait) India when:30d';
const HERP_REL   = /snake|serpent|venom|antiven|herpet|cobra|viper|krait|\bpythons?\b|mamba|adder|\bboa\b|anaconda|reptile|amphibian|lizard|gecko|chameleon|tortoise|turtle|crocodil|gharial|\bfrogs?\b|\btoads?\b/i;
const HERP_NOISE = /cobra kai|monty python|python (programming|code|developer|library|script|software)|snake river|snake game|snake oil|stock|shares|cobra (verde|gold|commander)/i;

let herp = safeJSON(HERP_KEY, null);
let herpBusy = false, herpFailed = false;
let researchTab = 'projects';

/* Feeds are fetched server-side by the user's own Apps Script ("feed" action) because
   browsers can't read them (CORS) and corsproxy.io now demands an API key. The public
   proxies remain only as a fallback for when the script hasn't been updated. */
async function proxiedText(url) {
  if (SHEET_URL) {
    try {
      const d = await fetchJSON(keyed(SHEET_URL + (SHEET_URL.includes('?') ? '&' : '?') + 'action=feed&url=' + encodeURIComponent(url)), 20000);
      if (d && d.ok && d.text) return d.text;
    } catch { /* fall through */ }
  }
  try { return await fetchFeed('https://api.allorigins.win/raw?url=' + encodeURIComponent(url), 15000); }
  catch { return fetchFeed('https://corsproxy.io/?url=' + encodeURIComponent(url), 12000); }
}
const decodeEntities = s => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };

function parseNewsItems(text) {
  const xml = new DOMParser().parseFromString(text, 'text/xml');
  const seen = new Set();
  return [...xml.querySelectorAll('item')].map(it => {
    const g = tag => { const n = it.querySelector(tag); return n ? n.textContent : ''; };
    let title = g('title').trim();
    const source = g('source').trim();
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3)).trim();
    return { title, source, link: g('link').trim(), ts: Date.parse(g('pubDate')) || 0 };
  }).filter(x => {
    if (!x.title || !/^https?:/.test(x.link) || !HERP_REL.test(x.title) || HERP_NOISE.test(x.title)) return false;
    const k = x.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40);
    if (seen.has(k)) return false;
    seen.add(k); return true;
  }).sort((a, b) => b.ts - a.ts).slice(0, 8);
}

async function herpNews(q, india) {
  const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(q) +
    (india ? '&hl=en-IN&gl=IN&ceid=IN:en' : '&hl=en-US&gl=US&ceid=US:en');
  return parseNewsItems(await proxiedText(url));
}

async function herpPapers(india) {
  const to = todayStr(), from = offsetDate(to, india ? -270 : -120);   // newest first; India output is sparser, so look further back
  const topic = '(TITLE_ABS:"snake venom" OR TITLE_ABS:antivenom OR TITLE_ABS:antivenin OR TITLE_ABS:snakebite OR TITLE_ABS:herpetology OR TITLE_ABS:"venomous snake" OR TITLE_ABS:"snake species" OR TITLE_ABS:"snake toxin")';
  const q = topic + ' AND FIRST_PDATE:[' + from + ' TO ' + to + ']' + (india ? ' AND (TITLE_ABS:India OR AFF:"India")' : '');
  const url = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=lite&pageSize=8' +
    '&sort=' + encodeURIComponent('P_PDATE_D desc') + '&query=' + encodeURIComponent(q);
  const d = await fetchJSON(url, 15000);
  return ((d.resultList && d.resultList.result) || []).map(r => ({
    title: decodeEntities(String(r.title || '').replace(/<[^>]+>/g, '')).replace(/\.$/, '').trim(),
    source: r.journalTitle || (r.source === 'PPR' ? 'Preprint' : r.source || ''),
    authors: String(r.authorString || '').split(',').slice(0, 2).join(',').replace(/\.$/, ''),
    ts: Date.parse(r.firstPublicationDate) || 0,
    link: r.doi ? 'https://doi.org/' + r.doi : 'https://europepmc.org/article/' + r.source + '/' + r.id
  })).filter(p => p.title);
}

const herpShowing = () => screen === 'research' && researchTab === 'herp';

async function refreshHerp(force) {
  if (herpBusy) return herp;
  if (!force && herp && Date.now() - herp.ts < HERP_TTL) return herp;
  herpBusy = true; herpFailed = false;
  if (herpShowing()) renderHerp();
  const res = await Promise.allSettled([
    herpNews(HERP_Q_WORLD, false), herpNews(HERP_Q_INDIA, true), herpPapers(false), herpPapers(true)]);
  const val = (r, k) => r.status === 'fulfilled' ? r.value : ((herp && herp[k]) || []);
  if (res.some(r => r.status === 'fulfilled')) {
    herp = { ts: Date.now(), newsWorld: val(res[0], 'newsWorld'), newsIndia: val(res[1], 'newsIndia'),
             papersWorld: val(res[2], 'papersWorld'), papersIndia: val(res[3], 'papersIndia') };
    try { localStorage.setItem(HERP_KEY, JSON.stringify(herp)); } catch (e) { logErr(e); }
  } else herpFailed = true;
  herpBusy = false;
  if (herpShowing()) renderHerp();
  return herp;
}

function setResearchTab(t) {
  researchTab = t; render();
  if (t === 'herp') refreshHerp(false);
}
const researchTabsHTML = () => `<div class="seg" role="tablist">
  <button type="button" role="tab" class="${researchTab === 'projects' ? 'on' : ''}" onclick="setResearchTab('projects')">Projects</button>
  <button type="button" role="tab" class="${researchTab === 'herp' ? 'on' : ''}" onclick="setResearchTab('herp')">Snakes &amp; venom</button>
</div>`;

function herpAge(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago';
}
function herpDay(ts) {
  if (!ts) return '';
  const d = Math.round((Date.now() - ts) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? d + ' days ago' : new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
function herpListHTML(items) {
  if (!items || !items.length) return '<div class="herp-empty">Nothing new in this window.</div>';
  return '<div class="herp-group">' + items.slice(0, 5).map(i =>
    `<a class="herp-item" href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">
      <div class="herp-title">${esc(i.title)}</div>
      <div class="herp-meta">${esc([i.source, i.authors, herpDay(i.ts)].filter(Boolean).join(' · '))}</div>
    </a>`).join('') + '</div>';
}

function renderHerp() {
  const v = document.getElementById('view');
  document.getElementById('fab').style.display = 'none';
  let html = `<div style="padding:16px 0 4px;font-size:22px;font-weight:700;letter-spacing:-.5px">Research</div>` + researchTabsHTML();
  html += `<div class="herp-bar"><span>${herpBusy ? 'Checking the latest…' : herp ? 'Updated ' + herpAge(herp.ts) : 'Not loaded yet'}</span>
    <button type="button" class="herp-refresh" onclick="refreshHerp(true)" ${herpBusy ? 'disabled' : ''}>Refresh</button></div>`;
  if (herpFailed && !herp) html += `<div class="herp-empty">Couldn't reach the news sources. Check your connection and tap Refresh.</div>`;
  if (herp) {
    html += `<div class="section-label">World · News</div>${herpListHTML(herp.newsWorld)}
      <div class="section-label">India · News</div>${herpListHTML(herp.newsIndia)}
      <div class="section-label">World · New research</div>${herpListHTML(herp.papersWorld)}
      <div class="section-label">India · New research</div>${herpListHTML(herp.papersIndia)}`;
  }
  html += `<div class="herp-note">Headlines come from Google News and papers from Europe PMC (including preprints). Links open in your browser. Papers are not medical advice.</div>`;
  v.innerHTML = html;
  v.dataset.hasContent = '1';
}

/* Spoken digest for the morning brief */
async function herpScript() {
  let h = herp;
  if (!h || Date.now() - h.ts >= HERP_TTL)
    h = await Promise.race([refreshHerp(false), new Promise(r => setTimeout(() => r(herp), 20000))]);
  if (!h) throw 0;
  const clean = t => t.replace(/[.!?]+$/, '');
  const say = list => list.slice(0, 2).map(i => clean(i.title) + '.').join(' ');
  const parts = [];
  if (h.newsWorld && h.newsWorld.length) parts.push('Around the world: ' + say(h.newsWorld));
  if (h.newsIndia && h.newsIndia.length) parts.push('In India: ' + say(h.newsIndia));
  const p = (h.papersIndia && h.papersIndia[0]) || (h.papersWorld && h.papersWorld[0]);
  if (p) parts.push('New research: ' + clean(p.title) + (p.source ? ', in ' + p.source : '') + '.');
  if (!parts.length) throw 0;
  return 'Snake and venom watch. ' + parts.join(' ');
}
