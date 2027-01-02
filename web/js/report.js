/* ================= Meeting reports =================
   Weekly update, Monthly update and Year overview, built from the tasks of the PLANNER sheet
   with the same groups as its own meeting tabs: Completed, In progress, Pending, Planned, Key numbers, Meetings.
   A task counts as completed in a period if it was due in it or finished in it. */
const RP_KINDS = {
  week:  { title: 'Weekly update',  sub: 'What got done this week and what is next', next: 'Next week' },
  month: { title: 'Monthly update', sub: 'The month so far, goals and key numbers', next: 'Next month' },
  year:  { title: 'Year overview',  sub: 'Goals, achievements and progress by month', next: 'Next year' },
};
let rp = null;          // { kind, off } while a report is on screen
let rpSlides = [], rpAt = 0;
const rpDate = (d, o) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', o || { day: 'numeric', month: 'short' });

function rpPeriod(kind, off) {
  const n = new Date(todayStr() + 'T12:00:00'), y = n.getFullYear(), m = n.getMonth();
  let s, e;
  if (kind === 'week') { s = new Date(y, m, n.getDate() - (n.getDay() + 6) % 7 + off * 7); e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6); }
  else if (kind === 'month') { s = new Date(y, m + off, 1); e = new Date(y, m + off + 1, 0); }
  else { s = new Date(y + off, 0, 1); e = new Date(y + off, 11, 31); }
  const S = toDateStr(s), E = toDateStr(e);
  return { s: S, e: E, label: kind === 'year' ? String(s.getFullYear()) : kind === 'month' ? rpDate(S, { month: 'long', year: 'numeric' })
    : rpDate(S) + ' – ' + rpDate(E, { day: 'numeric', month: 'short', year: 'numeric' }) };
}
const rpStore = () => safeJSON('arc.reports', {});
const rpId = (kind, p) => kind + ':' + p.s;
function rpSave(id, patch) { const all = rpStore(); all[id] = Object.assign({}, all[id], patch, { at: Date.now() }); storeLocal('arc.reports', all); cloudMark(); }
/* The report to open: the one that has just ended while the new period is only starting */
const rpWork = () => { const s = tasks.some(t => t.planner); return tasks.filter(t => (s ? t.planner : t.category === 'WORK') && plExt(t).type !== 'Meeting'); };
const rpDoneDay = t => t.completedAt ? toDateStr(new Date(t.completedAt)) : t.due;
function rpDoneIn(p) { const i = d => !!d && d >= p.s && d <= p.e; return rpWork().filter(t => t.done && (i(t.due) || i(rpDoneDay(t)))).length; }
function rpStart(kind) {
  const d = todayStr(), fresh = kind === 'week' ? d === rpPeriod('week', 0).s : kind === 'month' ? Number(d.slice(8)) <= 5 : d.slice(5, 7) === '01';
  return rpDoneIn(rpPeriod(kind, -1)) && (fresh || !rpDoneIn(rpPeriod(kind, 0))) ? -1 : 0;
}

const rpKey = s => s.toLowerCase().replace(/\s+/g, ' ').replace(/[\s.]+$/, '').trim();
/* "RVT - Tracking" done four times is one line with ×4 */
function rpGroup(list) {
  const map = new Map();
  for (const t of list) {
    const key = rpKey(t.title);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(t);
  }
  return [...map].map(([key, ts]) => {
    ts.sort((a, b) => (a.due || '').localeCompare(b.due || ''));
    const last = ts[ts.length - 1], notes = [...new Set(ts.map(t => (t.notes || '').trim()).filter(Boolean))];
    const dates = [...new Set(ts.map(t => t.due).filter(Boolean))];
    const late = !last.done && dates[0] && dates[0] < todayStr();
    const qty = new Map(); ts.forEach(t => { const e = plExt(t), q = Number(e.qty); if (e.qty && e.unit && isFinite(q)) qty.set(e.unit, (qty.get(e.unit) || 0) + q); });
    return { key, id: last.id, qty: [...qty].map(([u, q]) => +q.toFixed(2) + ' ' + u).join(', '), title: last.title.replace(/[\s.]+$/, ''), n: ts.length, note: notes.join(' · '), weight: Math.max(...ts.map(t => pri(t.priority).weight)), due: dates[0] || '',
      when: !dates.length ? '' : dates.length === 1 ? rpDate(dates[0]) : rpDate(dates[0]) + ' – ' + rpDate(dates[dates.length - 1]),
      attention: (PL_ATTENTION.find(a => a[0] === last.priority) || [])[1], late, status: taskStatus(last) };
  }).sort((a, b) => b.weight - a.weight || (a.due || '9999').localeCompare(b.due || '9999'));
}

function rpBuild(kind, off) {
  const p = rpPeriod(kind, off), nx = rpPeriod(kind, off + 1), id = rpId(kind, p), saved = rpStore()[id] || {}, hide = saved.hide || [];
  const inP = (d, q) => !!d && d >= q.s && d <= q.e, now = off === 0 || off === rpStart(kind);
  const sheetOnly = tasks.some(t => t.planner), all = tasks.filter(t => sheetOnly ? t.planner : t.category === 'WORK');
  const undated = all.filter(t => t.done && !t.due && !t.completedAt).length;
  const lv = t => plExt(t).level, meet = t => plExt(t).type === 'Meeting';
  const work = all.filter(t => !meet(t));
  const doneDay = t => t.completedAt ? toDateStr(new Date(t.completedAt)) : t.due;
  const done = work.filter(t => t.done && (inP(t.due, p) || inP(doneDay(t), p)));
  const goalLv = kind === 'month' ? ['Month'] : kind === 'year' ? ['Year', '5 Years'] : [];
  const isGoal = t => goalLv.includes(lv(t));
  // open work: due in the period, or still carried over / undated at this level when looking at the current period
  const mine = t => kind === 'week' ? lv(t) === 'Week' : kind === 'month' ? ['Week', 'Month'].includes(lv(t)) : lv(t) !== '5 Years';
  const open = work.filter(t => !t.done && !isGoal(t) && (inP(t.due, p) || (now && mine(t) && (!t.due || t.due < p.s))));
  const goals = work.filter(t => isGoal(t) && (!t.done || done.includes(t)));
  const sec = (sid, title, list) => {
    const items = rpGroup(list), show = items.filter(i => !hide.includes(sid + '|' + i.key));
    return { id: sid, title, items: show, count: show.reduce((a, i) => a + i.n, 0), left: items.length - show.length };
  };
  const st = s => open.filter(t => taskStatus(t) === s);
  const doneWork = done.filter(t => !isGoal(t));
  const big = t => kind !== 'year' || ['Month', 'Year'].includes(lv(t)) || pri(t.priority).weight >= 3;
  const sections = [
    ...(goalLv.length ? [sec('goals', kind === 'month' ? 'Goals for the month' : 'Goals', goals)] : []),
    sec('done', kind === 'year' ? 'Key achievements' : 'Completed', doneWork.filter(big)),
    sec('prog', 'In progress', st('In Progress')), sec('pend', 'Pending', st('Pending')), sec('plan', 'Planned', st('Planned')),
    sec('next', RP_KINDS[kind].next, work.filter(t => !t.done && inP(t.due, nx) && !goals.includes(t))),
  ];
  const by = i => sections.find(s => s.id === i);
  const hidden = by('done').left ? doneWork.filter(big).length - by('done').count : 0;
  const units = new Map(), noUnit = [];
  for (const t of work) {
    const e = plExt(t), q = Number(e.qty); if (!e.qty || !isFinite(q)) continue;
    const isDone = done.includes(t); if (!isDone && !(inP(t.due, p) && !t.done)) continue;
    if (!e.unit) { noUnit.push(t.title); continue; }
    const k = e.unit.toLowerCase(), u = units.get(k) || { unit: e.unit, done: 0, left: 0 };
    u[isDone ? 'done' : 'left'] += q; units.set(k, u);
  }
  // completed over time: days, weeks or months
  const bars = [], count = (a, b) => done.filter(t => { const d = inP(t.due, p) ? t.due : doneDay(t); return d >= a && d <= b; }).length;
  if (kind === 'week') for (let i = 0; i < 7; i++) { const d = offsetDate(p.s, i); bars.push([rpDate(d, { weekday: 'short' }), count(d, d)]); }
  else if (kind === 'month') for (let d = p.s; d <= p.e; d = offsetDate(d, 7)) { const e = offsetDate(d, 6) > p.e ? p.e : offsetDate(d, 6); bars.push([Number(d.slice(8)) + '–' + Number(e.slice(8)), count(d, e)]); }
  else for (let m = 1; m <= 12; m++) { const d = p.s.slice(0, 5) + String(m).padStart(2, '0'); bars.push([rpDate(d + '-01', { month: 'short' }), count(d + '-01', d + '-31')]); }
  // finished work in the order it happened: by day in a week, by week in a month
  const seen = new Map(); doneWork.forEach(t => seen.set(rpKey(t.title), (seen.get(rpKey(t.title)) || 0) + 1));
  const routine = t => { const n = seen.get(rpKey(t.title)); return kind !== 'year' && (n >= 3 || (n >= 2 && !!t.repeat) || t.repeat === 'DAILY'); };
  const routineKeys = new Set(doneWork.filter(routine).map(t => rpKey(t.title)));
  const groups = [], shown = doneWork.filter(t => !hide.includes('done|' + rpKey(t.title)));
  if (kind !== 'year') {
    const step = kind === 'week' ? 1 : 7;
    for (let d = p.s; d <= p.e; d = offsetDate(d, step)) {
      const end = offsetDate(d, step - 1) > p.e ? p.e : offsetDate(d, step - 1);
      const list = shown.filter(t => { if (routineKeys.has(rpKey(t.title))) return false; const on = doneDay(t), x = !inP(t.due, p) || (on < t.due && inP(on, p)) ? on : t.due; return x >= d && x <= end; });
      if (list.length) groups.push({ label: kind === 'week' ? rpDate(d, { weekday: 'long', day: 'numeric', month: 'long' }) : rpDate(d) + (end > d ? ' – ' + rpDate(end) : ''), items: rpGroup(list) });
    }
  }
  const usual = rpGroup(shown.filter(t => routineKeys.has(rpKey(t.title))));
  if (usual.length && kind !== 'year') groups.push({ label: 'Routine work', items: usual });
  const missing = [...new Set((kind === 'year' ? [{ items: by('done').items }] : groups).flatMap(g => g.items.filter(i => !i.note).map(i => i.id)))];
  // the few things worth saying first: chosen with the star, otherwise one-off work that matters and has a result
  const all1 = by('done').items, score = i => i.weight + (i.note ? 2 : 0) - (routineKeys.has(i.key) ? 4 : 0);
  const top = saved.top ? saved.top.map(k => all1.find(i => i.key === k)).filter(Boolean) : all1.filter(i => score(i) >= 3).sort((a, b) => score(b) - score(a)).slice(0, 4);
  const prev = rpDoneIn(rpPeriod(kind, off - 1));
  return { kind, off, id, p, groups, missing, top, picked: !!saved.top, prev, noNote: missing.length, title: RP_KINDS[kind].title, sections, by, bars, undated, units: [...units.values()], noUnit, sheetOnly,
    meetings: all.filter(t => meet(t) && inP(t.due, p)).sort((a, b) => a.due.localeCompare(b.due)).map(t => ({ title: t.title, when: rpDate(t.due), note: (t.notes || '').trim() })),
    stats: [['Completed', done.length - hidden], ['In progress', by('prog').count], ['Pending', by('pend').count], ['Planned', by('plan').count]],
    late: open.filter(t => t.due && t.due < todayStr()).length, left: sections.reduce((a, s) => a + s.left, 0), msg: saved.msg || '', ask: saved.ask || '' };
}
const rpMeta = (i, sid) => [sid === 'goals' ? i.status : '', i.attention && i.attention !== 'None' ? i.attention : '', i.when].filter(Boolean).join(' · ');
const rpList = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
/* The opening paragraph, stating only what the tasks say */
function rpSummary(r) {
  const n = r.stats.map(s => s[1]), top = r.top.slice(0, 3).map(i => i.title), out = [];
  out.push(n[0] ? n[0] + (n[0] === 1 ? ' task was' : ' tasks were') + ' completed' + (top.length ? ', including ' + rpList(top) : '') + '.' : 'No tasks were completed in this period.');
  const open = [n[1] ? n[1] + ' in progress' : '', n[2] ? n[2] + ' pending' : '', n[3] ? n[3] + ' planned' : ''].filter(Boolean);
  if (open.length) out.push('Still open: ' + rpList(open) + (r.late ? ' (' + r.late + ' overdue)' : '') + '.');
  if (r.units.some(u => u.done)) out.push('Key numbers: ' + rpList(r.units.filter(u => u.done).map(u => +u.done.toFixed(2) + ' ' + u.unit)) + '.');
  return out.join(' ');
}
const rpUnit = u => ({ n: String(+u.done.toFixed(2)), t: u.unit + (u.left ? ' (' + +u.left.toFixed(2) + ' more planned)' : '') });

/* ---- Choosing and preparing ---- */
function renderMeetingHome() {
  rp = null;
  document.querySelector('#meeting .meeting-title').textContent = 'Meeting';
  document.getElementById('meetingModes').style.display = 'none';
  document.getElementById('meetingBody').innerHTML = `<p class="rp-lead">What is the meeting about?</p>` +
    Object.entries(RP_KINDS).map(([k, v]) => `<button type="button" class="rp-pick" data-rp="${k}"><b>${v.title}</b><span>${v.sub}</span><small>${rpPeriod(k, rpStart(k)).label}</small></button>`).join('') +
    (featOn('meeting') ? '<button type="button" class="ghost-btn" data-rp="live">Open the live task list</button>' : '');
}
async function openReport(kind) {
  rp = { kind, off: rpStart(kind), auto: true };
  renderReport();
  if (!plReady() || !navigator.onLine) return;
  const el = document.getElementById('rpFresh'); if (el) el.textContent = 'Getting the latest from your sheet…';
  try { await plSync(); } catch (e) { /* the note below says how old the data is */ }
  if (rp && rp.auto && rp.kind === kind) rp.off = rpStart(kind);          // the refresh may have brought new results
  if (rp && !(document.activeElement && document.activeElement.closest('#meetingBody textarea'))) renderReport();
  else rpFresh();
}
function rpFresh() {
  const el = document.getElementById('rpFresh'); if (!el) return;
  const at = plLast || Number(localStorage.getItem('arc.planner.last')) || 0;
  el.textContent = !plReady() ? 'Your PLANNER sheet is not connected. This uses the Work tasks in ARC.'
    : plNote ? 'Could not refresh from your sheet. ' + (at ? 'Data from ' + new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + '.' : '')
    : 'From your PLANNER sheet, updated ' + new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
const rpBars = bars => { const max = Math.max(1, ...bars.map(b => b[1])); return `<div class="rp-bars" role="img" aria-label="Completed: ${esc(bars.map(b => b[0] + ' ' + b[1]).join(', '))}">` +
  bars.map(([l, n]) => `<div><i>${n || ''}</i><b style="height:${Math.round(n / max * 100)}%"></b><span>${esc(l)}</span></div>`).join('') + '</div>'; };
const rpStats = r => `<div class="rp-stats">${r.stats.map(([l, n]) => `<div><b>${n}</b><span>${l}</span></div>`).join('')}</div>`;

const rpPrev = r => r.prev ? `Previous ${r.kind}: ${r.prev} completed` : '';
const rpRow = (i, sid, meta, top) => `
  <div class="rp-item"><div><b>${esc(i.title)}${i.n > 1 ? ' <em>×' + i.n + '</em>' : ''}</b>${meta ? `<small${i.late ? ' class="late"' : ''}>${esc(meta)}</small>` : ''}${i.note ? `<p>${esc(i.note)}</p>` : ''}
    ${sid === 'done' ? `<div class="rp-acts"><button type="button" class="rp-add" data-rpadd="${esc(i.id)}">${i.note ? 'Add to note' : '+ Add a note'}</button><button type="button" class="rp-add" data-rpstar="${esc(i.key)}" aria-pressed="${!!top}">${top ? '★ Highlight' : '☆ Highlight'}</button></div>` : ''}</div>
  <button type="button" data-rphide="${esc(sid + '|' + i.key)}" aria-label="Leave out ${esc(i.title)}" title="Leave out of this report">✕</button></div>`;
function renderReport() {
  const r = rpBuild(rp.kind, rp.off), body = document.getElementById('meetingBody'), any = r.sections.some(s => s.items.length) || r.meetings.length;
  document.querySelector('#meeting .meeting-title').textContent = r.title;
  document.getElementById('meetingModes').style.display = 'none';
  const isTop = i => r.top.some(x => x.key === i.key);
  const unitName = { week: 'week', month: 'month', year: 'year' }[r.kind];
  body.innerHTML = `
    <div class="rp-period"><button type="button" data-rpoff="-1" aria-label="Previous ${unitName}">‹</button><b>${r.p.label}</b><button type="button" data-rpoff="1" aria-label="Next ${unitName}" ${r.off >= 0 ? 'disabled' : ''}>›</button></div>
    <div id="rpFresh" class="rp-fresh" role="status"></div>
    ${any ? `<button type="button" class="primary-btn" data-rpgo="present" style="margin-top:14px">Present</button>
    <div class="rp-two"><button type="button" class="ghost-btn" data-rpgo="pdf">Save as PDF</button><button type="button" class="ghost-btn" data-rpgo="text">Share as text</button></div>` : ''}
    ${!r.stats[0][1] ? `<p class="rp-note">Nothing is marked completed in this ${unitName} yet. <button type="button" class="rp-link" data-rpoff="-1">See the previous ${unitName}</button></p>` : ''}
    <p class="rp-sum">${esc(rpSummary(r))}</p>
    ${rpStats(r)}
    ${r.prev ? `<p class="rp-note">${rpPrev(r)}</p>` : ''}
    ${r.top.length ? `<div class="section-label">Highlights</div>${r.top.map(i => `<div class="rp-top"><b>${esc(i.title)}</b>${i.note ? `<p>${esc(i.note)}</p>` : ''}</div>`).join('')}
      <p class="rp-note">${r.picked ? 'Your choice.' : 'Picked by ARC.'} Use ☆ Highlight below to change them, up to 5.</p>` : ''}
    ${r.missing.length ? `<div class="rp-miss"><span>${r.missing.length} completed ${r.missing.length > 1 ? 'items have' : 'item has'} no note</span><button type="button" data-rpgo="notes">Add notes</button></div>` : ''}
    ${r.kind === 'week' ? '' : `<div class="section-label">Completed over the ${unitName}</div>${rpBars(r.bars)}`}
    ${r.groups.length ? `<div class="section-label">Work completed · ${r.by('done').count}</div>` +
      r.groups.map(g => `<h3 class="rp-day">${esc(g.label)}</h3>` + g.items.map(i => rpRow(i, 'done', i.qty, isTop(i))).join('')).join('') : ''}
    ${r.units.length ? `<div class="section-label">Key numbers</div>` + r.units.map(rpUnit).map(u => `<div class="rp-num"><b>${esc(u.n)}</b> ${esc(u.t)}</div>`).join('') : ''}
    ${r.noUnit.length ? `<p class="rp-note">${r.noUnit.length} task${r.noUnit.length > 1 ? 's have' : ' has'} a Qty but no Unit, so ${r.noUnit.length > 1 ? 'they are' : 'it is'} not counted: ${esc([...new Set(r.noUnit)].join(', '))}</p>` : ''}
    ${r.undated ? `<p class="rp-note">${r.undated} completed task${r.undated > 1 ? 's have' : ' has'} no deadline, so ARC cannot tell when ${r.undated > 1 ? 'they were' : 'it was'} done. Add a deadline to include ${r.undated > 1 ? 'them' : 'it'}.</p>` : ''}
    <div class="section-label">Main message</div>
    <textarea data-rpnote="msg" rows="2" placeholder="The one thing they should remember (optional)">${esc(r.msg)}</textarea>
    <div class="section-label">Support or decisions needed</div>
    <textarea data-rpnote="ask" rows="2" placeholder="One per line (optional)">${esc(r.ask)}</textarea>
    ${r.sections.filter(s => s.items.length && !(s.id === 'done' && r.groups.length)).map(s => `<div class="section-label">${s.title} · ${s.count}</div>` + s.items.map(i => rpRow(i, s.id, rpMeta(i, s.id) + (i.late ? ' · Overdue' : ''), isTop(i))).join('')).join('')}
    ${r.meetings.length ? `<div class="section-label">Meetings</div>` + r.meetings.map(m => `<div class="rp-item"><div><b>${esc(m.title)}</b><small>${m.when}</small>${m.note ? `<p>${esc(m.note)}</p>` : ''}</div></div>`).join('') : ''}
    ${r.left ? `<button type="button" class="ghost-btn" data-rpgo="unhide">Bring back ${r.left} left out</button>` : ''}
    <div class="footer-space"></div>`;
  rpFresh();
}
document.getElementById('meeting').addEventListener('input', e => {
  const k = e.target.dataset && e.target.dataset.rpnote; if (k && rp) rpSave(rpId(rp.kind, rpPeriod(rp.kind, rp.off)), { [k]: e.target.value });
});
document.getElementById('meeting').addEventListener('click', e => {
  const b = e.target.closest('[data-rp],[data-rpoff],[data-rpgo],[data-rphide],[data-rpadd],[data-rpstar]'); if (!b) return;
  if (b.dataset.rpadd) { askNote(b.dataset.rpadd, true); return; }
  if (b.dataset.rp === 'live') { document.getElementById('meetingModes').style.display = ''; rp = { live: true }; renderMeeting(); return; }
  if (b.dataset.rp) { openReport(b.dataset.rp); document.getElementById('meeting').scrollTop = 0; return; }
  if (!rp || rp.live) return;
  if (b.dataset.rpoff) { rp.off = Math.min(0, rp.off + Number(b.dataset.rpoff)); rp.auto = false; renderReport(); return; }
  const id = rpId(rp.kind, rpPeriod(rp.kind, rp.off));
  if (b.dataset.rphide) { rpSave(id, { hide: [...((rpStore()[id] || {}).hide || []), b.dataset.rphide] }); renderReport(); return; }
  const r = rpBuild(rp.kind, rp.off), go = b.dataset.rpgo;
  if (b.dataset.rpstar) {
    const k = b.dataset.rpstar, cur = r.top.map(i => i.key);
    if (!cur.includes(k) && cur.length >= 5) { showUndo('Up to 5 highlights. Take one off first.', null); return; }
    const m = document.getElementById('meeting'), y = m.scrollTop, h = m.scrollHeight;
    rpSave(id, { top: cur.includes(k) ? cur.filter(x => x !== k) : [...cur, k] }); renderReport(); m.scrollTop = y + m.scrollHeight - h; return;
  }
  if (go === 'notes') { r.missing.forEach(x => askNote(x, true)); return; }
  if (go === 'unhide') { rpSave(id, { hide: [] }); renderReport(); }
  else if (go === 'present') openSlides(r);
  else if (go === 'pdf') rpPDF(r);
  else if (go === 'text') rpShare(r);
});
/* Back inside Meeting: slides → report → choices. False when Meeting itself should close. */
function meetingBack() {
  if (document.getElementById('slides').classList.contains('open')) { closeSlides(); return true; }
  if (rp) { renderMeetingHome(); return true; }
  return false;
}

/* ---- Presenting ---- */
const rpLines = s => s.split('\n').map(x => x.trim()).filter(Boolean);
function rpPages(r) {
  const out = [`<div class="sl-title"><p>${esc(r.p.label)}</p><h1>${r.title}</h1><h3>${esc(r.msg || rpSummary(r))}</h3></div>`];
  if (r.top.length) out.push(`<h2>Highlights</h2><ul class="sl-top">${r.top.map(i => `<li><div><b>${esc(i.title)}</b>${i.note ? `<p>${esc(i.note)}</p>` : ''}</div></li>`).join('')}</ul>`);
  out.push(`<h2>At a glance${r.prev ? `<small>${rpPrev(r)}</small>` : ''}</h2>${rpStats(r)}<div class="sl-two"><div><h4>Completed over the ${r.kind}</h4>${rpBars(r.bars)}</div>` +
    (r.units.length ? `<div><h4>Key numbers</h4>${r.units.slice(0, 5).map(rpUnit).map(u => `<p class="sl-num"><b>${esc(u.n)}</b> ${esc(u.t)}</p>`).join('')}</div>` : '') + '</div>');
  const list = (title, items, count) => {
    const size = x => x.day ? 0.7 : 0.75 + (x.note ? x.note.split('\n').reduce((n, l) => n + Math.ceil((l.length || 1) / 110), 0) * 0.42 : 0), pages = []; let page = [], used = 0;
    items.forEach(x => { if (used + size(x) + (x.day ? 1 : 0) > 7 && page.length) { pages.push(page); page = []; used = 0; } page.push(x); used += size(x); });
    if (page.length) pages.push(page);
    pages.forEach((pg, n) => out.push(`<h2>${title}${count ? ` <span>${count}</span>` : ''}${pages.length > 1 ? `<small>${n + 1} of ${pages.length}</small>` : ''}</h2><ul>${pg.map(x => x.day ? `<li class="day">${esc(x.day)}</li>` :
      `<li><div><b>${esc(x.title)}${x.n > 1 ? ' <em>×' + x.n + '</em>' : ''}</b>${x.note ? `<p>${esc(x.note)}</p>` : ''}</div><small${x.late ? ' class="late"' : ''}>${esc(x.late ? 'Overdue, ' + x.when : x.when || '')}</small></li>`).join('')}</ul>`));
  };
  const put = id => { const s = r.by(id);
    if (id === 'done' && r.groups.length) { list('Work completed', r.groups.flatMap(g => [{ day: g.label }, ...g.items.map(i => ({ ...i, when: i.qty }))]), s.count); return; }
    if (s && s.items.length) list(s.title, s.items.map(i => id === 'goals' ? { ...i, when: i.status + (i.when ? ', ' + i.when : '') } : i), s.count); };
  ['goals', 'done', 'prog', 'pend', 'plan'].forEach(put);
  if (r.meetings.length) list('Meetings', r.meetings);
  put('next');
  const ask = rpLines(r.ask); if (ask.length) list('Support or decisions needed', ask.map(title => ({ title })));
  return out;
}
function showSlide(n) {
  rpAt = Math.max(0, Math.min(rpSlides.length - 1, n));
  const box = document.getElementById('slideBox'); box.innerHTML = rpSlides[rpAt]; box.scrollTop = 0;
  document.getElementById('slideNo').textContent = (rpAt + 1) + ' / ' + rpSlides.length;
  document.getElementById('slidePrev').disabled = rpAt === 0; document.getElementById('slideNext').disabled = rpAt === rpSlides.length - 1;
}
function openSlides(r) {
  rpSlides = rpPages(r); showSlide(0);
  const el = document.getElementById('slides'); el.classList.add('open');
  if (!isNative()) history.pushState({ modal: 'slides', layer: 3 }, '', location.href);
  try { if (el.requestFullscreen) el.requestFullscreen().catch(() => {}); } catch (e) { logErr(e); }
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { openSlides.lock = l; }).catch(() => {}); } catch (e) { logErr(e); }
  document.getElementById('slideNext').focus();
}
function closeSlides(fromPop) {
  document.getElementById('slides').classList.remove('open');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (openSlides.lock) { openSlides.lock.release().catch(() => {}); openSlides.lock = null; }
  if (!fromPop && history.state && history.state.modal === 'slides') { window._synthBack = true; setTimeout(() => { window._synthBack = false; }, 700); history.back(); }
}
(function slideControls() {
  const el = document.getElementById('slides'), box = document.getElementById('slideBox'); let x0 = null;
  document.getElementById('slidePrev').addEventListener('click', () => showSlide(rpAt - 1));
  document.getElementById('slideNext').addEventListener('click', () => showSlide(rpAt + 1));
  document.getElementById('slideClose').addEventListener('click', () => closeSlides());
  box.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  box.addEventListener('touchend', e => { if (x0 === null) return; const d = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(d) > 50) showSlide(rpAt + (d < 0 ? 1 : -1)); });
  document.addEventListener('keydown', e => {
    if (!el.classList.contains('open')) return;
    if (['ArrowRight', 'PageDown'].includes(e.key)) showSlide(rpAt + 1);
    else if (['ArrowLeft', 'PageUp'].includes(e.key)) showSlide(rpAt - 1);
    else if (e.key === 'Escape') closeSlides();
    else return;
    e.preventDefault();
  });
})();

/* ---- Taking it along ---- */
function rpHTML(r) {
  const block = (title, items) => items.length ? `${title ? `<h2>${title}</h2>` : ''}<table>${items.map(x => `<tr><td><b>${esc(x.title)}${x.n > 1 ? ' ×' + x.n : ''}</b>${x.note ? `<br><span>${esc(x.note)}</span>` : ''}</td><td class="w">${esc(x.late ? 'Overdue, ' + x.when : x.when || '')}</td></tr>`).join('')}</table>` : '';
  const max = Math.max(1, ...r.bars.map(b => b[1])), sec = id => { const s = r.by(id); if (id === 'done' && r.groups.length) return `<h2>Work completed (${s.count})</h2>` + r.groups.map(g => `<h3>${esc(g.label)}</h3>` + block('', g.items.map(i => ({ ...i, when: i.qty })))).join(''); return s ? block(s.title + ' (' + s.count + ')', s.items.map(i => id === 'goals' ? { ...i, when: i.status + (i.when ? ', ' + i.when : '') } : i)) : ''; };
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${r.title} ${esc(r.p.label)}</title><style>
    @page{size:A4;margin:16mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font:11pt/1.45 Inter,Roboto,'Segoe UI',sans-serif;color:#15201f;margin:0}
    h1{font-size:24pt;margin:0}header p{margin:2pt 0 0;color:#50605f}.m{font-size:13pt;margin:12pt 0 0}h2{font-size:13pt;color:#1d6a68;margin:18pt 0 4pt;break-after:avoid}h3{font-size:10.5pt;margin:9pt 0 0;break-after:avoid}.sum{margin:10pt 0 0}td span{white-space:pre-line}
    .s{display:flex;gap:10pt;margin:14pt 0}.s div{flex:1;border:1px solid #cfdad9;border-radius:6pt;padding:8pt 10pt}.s b{display:block;font-size:20pt}.s span{color:#50605f}
    table{width:100%;border-collapse:collapse}td{padding:5pt 0;border-bottom:1px solid #dfe7e6;vertical-align:top}tr{break-inside:avoid}td span{color:#50605f}.w{text-align:right;width:32%;color:#50605f;padding-left:10pt}
    .b{display:flex;align-items:flex-end;gap:6pt;height:80pt;break-inside:avoid}.b div{flex:1;text-align:center;font-size:8.5pt}.b i{display:block;background:#2f8f8c;margin:2pt 0}</style></head><body>
    <header><h1>${r.title}</h1><p>${esc(r.p.label)}</p></header>${r.msg ? `<p class="m">${esc(r.msg)}</p>` : ''}<p class="sum">${esc(rpSummary(r))}</p>
    <div class="s">${r.stats.map(([l, n]) => `<div><b>${n}</b><span>${l}</span></div>`).join('')}</div>
    ${r.prev ? `<p class="sum">${rpPrev(r)}</p>` : ''}${block('Highlights', r.top.map(i => ({ title: i.title, note: i.note })))}
    ${r.kind === 'week' ? '' : `<h2>Completed over the ${r.kind}</h2><div class="b">${r.bars.map(([l, n]) => `<div>${n || ''}<i style="height:${Math.round(n / max * 52)}pt"></i>${esc(l)}</div>`).join('')}</div>`}
    ${r.units.length ? '<h2>Key numbers</h2><table>' + r.units.map(rpUnit).map(u => `<tr><td><b>${esc(u.n)}</b> ${esc(u.t)}</td></tr>`).join('') + '</table>' : ''}
    ${['goals', 'done', 'prog', 'pend', 'plan'].map(sec).join('')}${block('Meetings', r.meetings)}${sec('next')}
    ${block('Support or decisions needed', rpLines(r.ask).map(title => ({ title })))}</body></html>`;
}
function rpPDF(r) {
  const html = rpHTML(r), name = 'ARC ' + r.title + ' ' + r.p.label;
  if (window.ArcPrint) { window.ArcPrint.print(html, name); return; }        // Android: the system print screen, "Save as PDF"
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden'; f.title = name;
  f.onload = () => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); };
  f.srcdoc = html; document.body.appendChild(f);
}
function rpText(r) {
  const L = [r.title.toUpperCase(), r.p.label]; if (r.msg) L.push('', r.msg);
  L.push('', rpSummary(r));
  const add = (t, items, goal) => { if (items.length) L.push('', t.toUpperCase(), ...items.map(i => '- ' + i.title + (i.n > 1 ? ' x' + i.n : '') + (goal ? ' (' + i.status + ')' : i.late ? ' (overdue, ' + i.when + ')' : i.when ? ' (' + i.when + ')' : '') + (i.note ? ': ' + i.note : ''))); };
  add('Highlights', r.top.map(i => ({ title: i.title, note: i.note })));
  if (r.groups.length) { L.push('', 'WORK COMPLETED'); r.groups.forEach(g => L.push('', g.label, ...g.items.map(i => '- ' + i.title + (i.n > 1 ? ' x' + i.n : '') + (i.qty ? ' (' + i.qty + ')' : '') + (i.note ? ': ' + i.note : '')))); }
  r.sections.filter(s => s.id !== 'next' && !(s.id === 'done' && r.groups.length)).forEach(s => add(s.title, s.items, s.id === 'goals'));
  add('Meetings', r.meetings); add(r.by('next').title, r.by('next').items);
  add('Support or decisions needed', rpLines(r.ask).map(title => ({ title })));
  return L.join('\n');
}
async function rpShare(r) {
  const text = rpText(r), title = r.title + ', ' + r.p.label;
  try {
    if (isNative()) { await window.Capacitor.Plugins.Share.share({ title, text }); return; }
    if (navigator.share && navigator.maxTouchPoints) { await navigator.share({ title, text }); return; }
    await navigator.clipboard.writeText(text); showUndo('Report copied. Paste it where you need it.', null);
  } catch (e) { if (!/cancel|abort/i.test(String(e && (e.name + e.message)))) { logErr(e); showUndo('The report could not be shared', null); } }
}

/* ---- A small note after each completed task ----
   Saved in the task's notes, which is the sheet's Remarks / Discussion column. */
let noteQueue = [], noteNow = null, noteMic = 0;
function askNote(id, now) {
  if (!now && !featOn('notes')) return;
  if (noteQueue.some(n => n.id === id) || (noteNow && noteNow.id === id)) return;
  const n = { id, manual: !!now, undo: null }; noteQueue.push(n);
  setTimeout(nextNote, 0);
}
/* Called right after a completion that can be undone; one made in the task form cannot */
function noteCanUndo(id) { const n = noteQueue.find(x => x.id === id); if (n) n.undo = snackAction; }
function dropNote(id) { noteQueue = noteQueue.filter(n => n.id !== id); if (noteNow && noteNow.id === id) closeNote(); }
function nextNote() {
  if (noteNow || !noteQueue.length) return;
  // never on top of a ringing alarm, the voice screen, a question or an open form
  if (alarmCurrent || vcEl.classList.contains('open') || arcModalBg.classList.contains('open') || sheet.classList.contains('open')) { clearTimeout(nextNote.tm); nextNote.tm = setTimeout(nextNote, 700); return; }
  const n = noteQueue.shift(), t = tasks.find(x => x.id === n.id);
  if (!t || !t.done) { nextNote(); return; }
  noteNow = n; snackEl.classList.remove('open');
  const old = (t.notes || '').trim(), el = document.getElementById('noteText');
  document.getElementById('noteTitle').textContent = t.title;
  document.getElementById('noteOld').textContent = old ? 'Already noted: ' + old : '';
  document.getElementById('noteUndo').style.display = n.undo ? '' : 'none';
  document.getElementById('noteHead').textContent = noteQueue.length ? 'Completed · ' + noteQueue.length + ' more after this' : 'Completed';
  document.getElementById('noteMsg').textContent = '';
  el.value = '';
  document.getElementById('noteCard').classList.add('open');
  if (!isNative() && matchMedia('(pointer: fine)').matches) el.focus({ preventScroll: true });
}
/* Back: leave the whole round of notes, not just this one */
function stopNotes() { noteQueue = []; closeNote(); }
function closeNote() {
  if (noteMic) { noteMic = 0; vcAbort(); document.getElementById('noteMicBtn').classList.remove('on'); }
  const el = document.getElementById('noteText');
  document.getElementById('noteCard').classList.remove('open'); el.blur(); noteNow = null;
  if (noteQueue.length) setTimeout(nextNote, 250);
}
function saveNote() {
  const text = document.getElementById('noteText').value.trim(), t = noteNow && tasks.find(x => x.id === noteNow.id);
  if (text && t) {
    const old = (t.notes || '').trim();
    t.notes = old ? old + '\n' + text : text; t.updatedAt = Date.now();
    save(); render();
    if (rp && !rp.live) { const m = document.getElementById('meeting'), y = m.scrollTop; renderReport(); m.scrollTop = y; }
  }
  closeNote();
}
document.getElementById('noteSave').addEventListener('click', saveNote);
document.getElementById('noteSkip').addEventListener('click', closeNote);
document.getElementById('noteUndo').addEventListener('click', () => { const u = noteNow && noteNow.undo; if (snackAction === u) snackAction = null; closeNote(); if (u) u(); });
document.getElementById('noteText').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) saveNote(); else if (e.key === 'Escape') closeNote(); });
const noteAdd = (base, text) => { const el = document.getElementById('noteText'); el.value = (base ? base + (/[.!?]$/.test(base) ? ' ' : '. ') : '') + text; };
document.getElementById('noteQuick').addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (b) noteAdd(document.getElementById('noteText').value.trim(), b.dataset.q); });
document.getElementById('noteMicBtn').addEventListener('click', async () => {
  const btn = document.getElementById('noteMicBtn'), msg = document.getElementById('noteMsg'), base = document.getElementById('noteText').value.trim();
  if (noteMic) { btn.classList.remove('on'); msg.textContent = ''; await Dictate.stop(); noteMic = 0; return; }
  noteMic = 1; btn.classList.add('on'); msg.textContent = 'Starting the microphone\u2026';
  Dictate.start({ text: '', plain: true,
    onReady: () => { msg.textContent = 'Listening. Tap the microphone again when you finish.'; },
    onText: t => { if (noteMic && t) noteAdd(base, t); },
    onEnd: err => { noteMic = 0; btn.classList.remove('on'); msg.textContent = LS_ERR[err] || LS_ERR.failed; } });
});
document.getElementById('noteText').addEventListener('input', () => { if (noteMic) { noteMic = 0; vcAbort(); document.getElementById('noteMicBtn').classList.remove('on'); document.getElementById('noteMsg').textContent = ''; } });
