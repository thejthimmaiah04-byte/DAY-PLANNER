/* ================= Voice assistant =================
   Tap the mic, talk. Phrases are understood on-device by a rule-based parser (instant, free,
   works offline once speech is transcribed). Chrome transcribes speech via Google's service,
   so the microphone needs internet. It listens until Done, showing the tasks as it goes. */
const VC_WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const VC_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const VC_NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const VC_VERBS = 'add|remind|create|call|send|buy|write|email|review|book|schedule|finish|prepare|check|pay|read|plan|submit|update|clean|fix|visit|meet|draft|order|print|pick|renew|follow';

/* ---- pure parsing (no DOM, no globals except date helpers) ---- */
function vcPrep(raw) {
  let s = ' ' + String(raw || '').replace(/[“”"]/g, '').replace(/\s+/g, ' ').trim() + ' ';
  s = s.replace(/\b([ap])\.\s?m\.?/gi, '$1m');
  s = s.replace(/\b(at|by|around|for|in|past|to|than)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi,
    (m, p, w) => p + ' ' + VC_NUMW[w.toLowerCase()]);
  return s;
}
function vcResolveHour(h, mer, hint) {
  if (mer === 'pm' && h < 12) return h + 12;
  if (mer === 'am' && h === 12) return 0;
  if (mer) return h;
  if (hint === 'pm' && h < 12) return h + 12;
  if (hint === 'am') return h;
  if (h >= 1 && h <= 6) return h + 12;      // "at 5" almost always means the afternoon
  return h;
}
const vcHM = (h, m) => String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');

function parseTaskUtterance(raw, now) {
  now = now || new Date();
  const today = toDateStr(now);
  let s = vcPrep(raw);
  const it = { title: '', due: null, dueExplicit: false, fixedTime: null, reminder: null, alarm: false,
               priority: 'MEDIUM', category: null, estimate: null, dest: null, wantsReminder: false };
  const take = (re, fn) => { const m = s.match(re); if (!m) return false; s = s.replace(re, ' '); fn(m); return true; };
  const lower = s.toLowerCase();
  const hint = /\b(evening|tonight|afternoon|night)\b/.test(lower) ? 'pm' : /\bmorning\b/.test(lower) ? 'am' : null;

  // destination
  take(/\b(?:and |also |too )?(?:to|in|on|into) google tasks?\b|\band google tasks?\b|\bgoogle tasks? too\b/i, () => { it.dest = 'both'; });
  take(/\b(?:only (?:here|in arc)|just here|not (?:to|in|on) google tasks?|arc only)\b/i, () => { it.dest = 'arc'; });
  // priority
  take(/\b(?:urgent(?:ly)?|asap|critical)\b/i, () => { it.priority = 'URGENT'; });
  take(/\b(?:high priority|priority high|important|top priority)\b/i, () => { it.priority = 'HIGH'; });
  take(/\b(?:low priority|priority low|no rush|whenever)\b/i, () => { it.priority = 'LOW'; });
  take(/\bmedium priority\b/i, () => { it.priority = 'MEDIUM'; });
  // category (explicit phrasing only, so "work" inside a title is left alone)
  take(/\b(?:under|in|for|as) (?:my |the )?(work|office|personal|home|vision|skills?|learning|study)(?: category| tasks?| list)?\b/i, m => {
    const k = m[1].toLowerCase();
    it.category = /work|office/.test(k) ? 'WORK' : /personal|home/.test(k) ? 'PERSONAL' : /vision/.test(k) ? 'VISION' : 'SKILL';
  });
  // duration
  take(/\bfor (half an? hour|an? hour|(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?))\b/i, m => {
    if (/half/i.test(m[1])) it.estimate = 30;
    else if (/^an? hour/i.test(m[1])) it.estimate = 60;
    else it.estimate = Math.round(parseFloat(m[2]) * (/^h/i.test(m[3]) ? 60 : 1));
  });
  // alarm / reminder words
  take(/\b(?:(?:and )?(?:with|put|keep) (?:an? |the )?alarm|set (?:an? )?alarm(?: for)?|alarm|ring me|wake me(?: up)?)\b/i, () => { it.alarm = true; });
  if (/\bremind me\b|\breminder\b/i.test(s)) it.wantsReminder = true;

  // date
  const setDue = (d) => { it.due = d; it.dueExplicit = true; };
  let dm;
  if (take(/\bday after tomorrow\b/i, () => setDue(offsetDate(today, 2)))) {}
  else if (take(/\btomorrow\b/i, () => setDue(offsetDate(today, 1)))) {}
  else if (take(/\b(?:today|tonight|this (?:morning|afternoon|evening))\b/i, () => setDue(today))) {}
  else if (take(/\bthis weekend\b/i, () => { const d = (6 - now.getDay() + 7) % 7; setDue(offsetDate(today, d)); })) {}
  else if (take(/\bin (\d+) (days?|weeks?)\b/i, m => setDue(offsetDate(today, Number(m[1]) * (/^w/i.test(m[2]) ? 7 : 1))))) {}
  else if (take(new RegExp('\\b(?:on |by |before |due )?(?:next |this |coming )?(' + VC_WEEKDAYS.join('|') + ')\\b', 'i'), m => {
    const target = VC_WEEKDAYS.indexOf(m[1].toLowerCase());
    setDue(offsetDate(today, (target - now.getDay() + 7) % 7));
  })) {}
  else if (take(new RegExp('\\b(?:on|by|before) (?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)?(?: (' + VC_MONTHS.join('|') + '))?\\b', 'i'), m => {
    const day = Number(m[1]); let mon = m[2] ? VC_MONTHS.indexOf(m[2].toLowerCase()) : now.getMonth(), yr = now.getFullYear();
    let d = new Date(yr, mon, day);
    if (toDateStr(d) < today) { if (m[2]) yr++; else mon++; d = new Date(yr, mon, day); }
    setDue(toDateStr(d));
  })) {}
  else if (take(new RegExp('\\b(' + VC_MONTHS.join('|') + ') (\\d{1,2})(?:st|nd|rd|th)?\\b', 'i'), m => {
    const mon = VC_MONTHS.indexOf(m[1].toLowerCase()), day = Number(m[2]); let yr = now.getFullYear();
    let d = new Date(yr, mon, day); if (toDateStr(d) < today) d = new Date(yr + 1, mon, day);
    setDue(toDateStr(d));
  })) {}

  // time
  let hh = null, mm = 0, got = false;
  const setT = (h, m) => { hh = h; mm = m; got = true; };
  got = take(/\b(half past|quarter past|quarter to)\s+(\d{1,2})\b(?:\s*(am|pm))?/i, m => {
    let h = vcResolveHour(Number(m[2]), (m[3] || '').toLowerCase(), hint);
    const k = m[1].toLowerCase();
    if (k === 'half past') setT(h, 30); else if (k === 'quarter past') setT(h, 15); else setT((h + 23) % 24, 45);
  });
  if (!got) got = take(/\b(?:at|by|around|@)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b/i, m => {
    const h0 = Number(m[1]); if (h0 > 24) return;
    setT(h0 > 12 && !m[3] ? h0 : vcResolveHour(h0, (m[3] || '').toLowerCase(), hint), Number(m[2] || 0));
  });
  if (!got) got = take(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i, m => setT(vcResolveHour(Number(m[1]), m[3].toLowerCase(), hint), Number(m[2] || 0)));
  if (!got) got = take(/\b([01]?\d|2[0-3]):([0-5]\d)\b/, m => setT(Number(m[1]), Number(m[2])));
  if (!got) got = take(/\b(?:noon|midday)\b/i, () => setT(12, 0));
  if (!got) {
    const pod = [[/\bin the morning\b|\bmorning\b/i, 9], [/\bin the afternoon\b|\bafternoon\b/i, 14], [/\bin the evening\b|\bevening\b/i, 18], [/\btonight\b/i, 20]];
    for (const [re, h] of pod) if (re.test(lower) && !/^\s*$/.test(s)) { setT(h, 0); break; }
  }
  s = s.replace(/\b(?:in the )?(?:morning|afternoon|evening)\b/gi, ' ');
  if (got && hh !== null && hh >= 0 && hh <= 23) {
    const t = vcHM(hh, mm);
    if (it.wantsReminder || it.alarm) it.reminder = t; else it.fixedTime = t;
  }

  // title
  let t = s;
  for (let i = 0; i < 4; i++) {
    t = t.replace(/^\s*(?:please |hey |ok |okay |can you |could you |i (?:need|want|have|should|must) to |i'?ve got to |let me |don'?t forget to |remember to |and |also |to )+/i, ' ')
         .replace(/^\s*(?:add|create|make|put|set|schedule|new)\s+(?:a |an |the |my )?(?:new )?(?:tasks?|to-?dos?|reminders?|items?|events?)?\s*(?:for|to do|called|named|to|that|:|-)?\s*/i, ' ')
         .replace(/^\s*(?:my )?tasks?\s*(?:for|today|are)?\s*[:,-]?\s*/i, ' ')
         .replace(/^\s*remind me\s*(?:to |about |that )?/i, ' ')
         .replace(/^\s*(?:set (?:a )?reminder|reminder)\s*(?:to |for |about )?/i, ' ');
  }
  t = t.replace(/\b(?:please|thanks|thank you)\b\s*$/i, ' ')
       .replace(/(?:\s|^)(?:on|at|by|for|to|in|due|and|of|a|the|from|with)\s*$/i, ' ')
       .replace(/^\s*[:,.\-–]+\s*|\s*[:,.\-–]+\s*$/g, '')
       .replace(/\s+/g, ' ').trim();
  t = t.replace(/(?:\s|^)(?:on|at|by|for|to|in|due|and|of|a|the|from|with)\s*$/i, '').trim();
  it.title = t ? t.charAt(0).toUpperCase() + t.slice(1) : '';

  // sensible defaults
  if (!it.category) {
    const w = it.title.toLowerCase();
    it.category = /\b(gym|run|walk|yoga|workout|doctor|dentist|family|mom|mum|dad|groceries|shopping|birthday|dinner|lunch with|temple|bank)\b/.test(w) ? 'PERSONAL'
      : /\b(read|study|learn|course|practice|paper|tutorial|revise)\b/.test(w) ? 'SKILL' : 'WORK';
  }
  return it;
}

function vcSplit(text) {
  const t = String(text || '').replace(/\b([ap])\.\s?m\b\.?/gi, '$1m').replace(/\s+/g, ' ').trim();
  const parts = t.split(new RegExp('\\s*(?:\\band then\\b|\\bthen\\b|\\balso\\b|\\bafter that\\b|\\bplus\\b|\\b(?:next|new|another|second|third) task(?: is)?\\b|(?<=\\w )(?=remind me to\\b)|\\band\\s+(?=(?:' + VC_VERBS + ')\\b)|;|\\.(?=\\s|$))\\s*', 'i')).filter(x => x && x.trim());
  const out = [];
  for (const p of parts) {
    const c = p.split(/\s*,\s*(?:and\s+)?/).filter(Boolean);
    if (c.length > 1 && c.every(x => x.trim().split(' ').length >= 2)) out.push(...c); else out.push(p);
  }
  return out;
}

/* A whole utterance -> list of task drafts. A date said once applies to the rest of the list. */
function parseMany(text, now) {
  now = now || new Date();
  // a piece that is only a day or a time ("tomorrow at 5") belongs to its neighbour, not to a task of its own
  const parts = [];
  let lead = '';
  for (const p of vcSplit(text)) {
    if (parseTaskUtterance(p, now).title) { parts.push((lead + ' ' + p).trim()); lead = ''; }
    else if (parts.length) parts[parts.length - 1] += ' ' + p; else lead += ' ' + p;
  }
  const items = parts.map(p => parseTaskUtterance(p, now)).filter(x => x.title);
  const carry = items.find(x => x.dueExplicit);
  const dest = items.find(x => x.dest);
  items.forEach(x => {
    if (!x.dueExplicit) x.due = carry ? carry.due : toDateStr(now);
    if (dest && !x.dest) x.dest = dest.dest;
  });
  return items;
}

/* Optional smarter understanding: Claude (through the user's Apps Script). Rules are the fallback. */
async function cloudParse(text) {
  if (!prefs.cloudNLU || !SHEET_URL || !sheetKey() || !navigator.onLine) return null;
  try {
    const now = new Date();
    const q = 'action=nlu&today=' + todayStr() + '&dow=' + now.toLocaleDateString('en-US', { weekday: 'long' }) + '&text=' + encodeURIComponent(text);
    const d = await fetchJSON(keyed(SHEET_URL + (SHEET_URL.includes('?') ? '&' : '?') + q), 15000);
    if (!d || !d.ok || !Array.isArray(d.items) || !d.items.length) return null;
    const okT = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '') ? s : null;
    return d.items.slice(0, 12).map(x => ({
      title: String(x.title || '').trim().slice(0, 120),
      due: /^\d{4}-\d{2}-\d{2}$/.test(x.due || '') ? x.due : todayStr(), dueExplicit: true,
      fixedTime: okT(x.fixedTime), reminder: okT(x.reminder), alarm: !!x.alarm,
      priority: ['URGENT', 'HIGH', 'MEDIUM', 'LOW'].includes(x.priority) ? x.priority : 'MEDIUM',
      category: ['WORK', 'PERSONAL', 'SKILL', 'VISION'].includes(x.category) ? x.category : 'WORK',
      estimate: Number(x.estimate) > 0 ? Math.round(Number(x.estimate)) : null, dest: null, wantsReminder: false
    })).filter(x => x.title);
  } catch { return null; }
}

/* ---- command routing ---- */
const VC_STOP = new Set(['a', 'an', 'the', 'my', 'to', 'of', 'for', 'and', 'on', 'it', 'task', 'tasks', 'that', 'this', 'as', 'done', 'complete', 'completed', 'finished']);
const vcWords = s => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !VC_STOP.has(w));
function vcMatch(query, pool) {
  const q = vcWords(query); if (!q.length) return [];
  return pool.map(t => {
    const w = vcWords(t.title);
    const hit = q.filter(x => w.some(y => y === x || (x.length > 3 && (y.startsWith(x) || x.startsWith(y))))).length;
    return { t, score: hit / q.length - (w.length > q.length ? 0.01 * (w.length - q.length) : 0) };
  }).filter(x => x.score >= 0.5).sort((a, b) => b.score - a.score);
}
function parseCommand(raw) {
  const t = String(raw || '').trim().replace(/[.!?]+$/, '');
  const l = t.toLowerCase();
  let m;
  if (/^(undo|cancel|never ?mind|forget it|stop|discard)$/.test(l)) return { intent: 'cancel' };
  if (/^(no|nope|nothing|that'?s all|that is all|that'?s it|i'?m done|all done|no thanks|no thank you|thanks|thank you)$/.test(l)) return { intent: 'done' };
  if (/^(?:please |start |give me |read |play |begin |open |the |my )*(?:wrap[ -]?up(?: (?:the|my) day)?|evening (?:brief|wrap[ -]?up)|close (?:out )?(?:the |my )?day)$/.test(l)) return { intent: 'brief', mode: 'evening' };
  if (/^(?:please |start |give me |read |play |begin |open |the |my )*(?:brief me|(?:morning |daily )?brief|good morning)$/.test(l)) return { intent: 'brief', mode: 'morning' };
  if ((m = l.match(/^(?:please )?(?:push|move|postpone|shift|reschedule)\s+(?:everything|all(?: my)?(?: (?:pending|unfinished|remaining|open|today'?s))?(?: tasks)?)\s+(?:to|until|till|for)\s+(.+)$/)))
    return { intent: 'moveAll', when: m[1] };
  if ((m = l.match(/^(?:please )?(?:move|push|postpone|reschedule|shift)\s+(.+?)\s+(?:to|until|till|for)\s+(.+)$/)))
    return { intent: 'move', query: m[1], when: m[2] };
  if ((m = l.match(/^(?:please )?(?:(?:mark|check)\s+(.+?)(?:\s+as)?\s+(?:done|complete|completed|finished)|(?:tick|cross|check)\s+off\s+(.+?)|(?:tick|cross)\s+(.+?)\s+off)$/)) && !/^(?:it|that)$/.test(m[1] || m[2] || m[3]))
    return { intent: 'complete', query: m[1] || m[2] || m[3] };
  if ((m = l.match(/^(?:i(?:'ve| have)? )?(?:finished|completed|done with|just finished|done)\s+(.+)$/)))
    return { intent: 'complete', query: m[1] };
  // "finish the report" and "check the drawings" are things to do, so they become tasks
  if (/^(?:please )?(?:what'?s|what is|what are|what do i|how many|tell me|(?:read|list|show)(?: me| out)*(?: my| what| the (?:tasks|agenda|schedule|plan)))\b/.test(l) && /\b(next|left|remaining|pending|today|tomorrow|agenda|schedule|plan|on my)\b/.test(l))
    return { intent: 'query', when: /\btomorrow\b/.test(l) ? 'tomorrow' : /\bnext\b/.test(l) ? 'next' : 'today' };
  return { intent: 'add' };
}

/* ---- Google Tasks (through the user's own Apps Script) ---- */
const gtToken = () => localStorage.getItem('arc.gtToken') || '';
const gtReady = () => !!(plUrl() && gtToken());
async function gtCall(action, params) {
  const q = new URLSearchParams(Object.assign({ action, token: gtToken() }, params || {}));
  const d = await fetchJSON(plUrl() + (plUrl().includes('?') ? '&' : '?') + q.toString(), 20000);
  if (!d || !d.ok) throw new Error((d && d.error) || 'Google Tasks request failed');
  return d;
}
function gtNotes(t) {
  const bits = [];
  if (t.fixedTime) bits.push('At ' + fmtTime(...t.fixedTime.split(':').map(Number)));
  if (t.reminder) bits.push('Reminder ' + fmtTime(...t.reminder.split(':').map(Number)));
  bits.push(pri(t.priority).label + ' priority', cat(t.category).label);
  if (t.notes) bits.push(t.notes);
  return bits.join(' · ') + '\nFrom ARC';
}
async function gtPush(t) {
  const d = await gtCall('gtAdd', { title: t.title, notes: gtNotes(t), due: t.due || '' });
  t.gtaskId = d.id; t.gtPending = false;
  save();
  return d.id;
}
async function gtFlush() {              // retry anything that couldn't reach Google earlier
  if (!gtReady()) return;
  for (const t of tasks.filter(x => x.gtPending && !x.gtaskId && !x.done)) { try { await gtPush(t); } catch { break; } }
}

/* ---- speech in / out ---- */
const vc = { run: 0, active: false, busy: false };
async function say(text) {
  if (await cloudSay(text, () => !vc.active)) return;
  const r = await Speech.speak(text);
  if (vc.active && r === 'failed') showUndo('ARC could not speak. Check Voice in the daily brief.', null);
  else if (vc.active && Speech.muted()) showUndo('Media volume is at zero, so you cannot hear ARC.', null);
}
const vcAbort = () => { Dictate.cancel(); Speech.stop(); try { if (cloudAudio) cloudAudio.pause(); } catch (e) { logErr(e); } };

/* ---- spoken wording ---- */
const vcPick = a => a[Math.floor(Math.random() * a.length)];
const vcClock = hhmm => { const [h, m] = hhmm.split(':').map(Number); return fmtTime(h, m).replace(':00', ''); };
function vcDay(d) {
  const t = todayStr();
  return d === t ? 'today' : d === offsetDate(t, 1) ? 'tomorrow' : 'on ' + fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' });
}
function vcSpeakItem(it) {                      // short, the way a person would say it back
  let s = it.title;
  const t = it.fixedTime || it.reminder;
  s += ' ' + vcDay(it.due) + (t ? ' at ' + vcClock(t) : '');
  if (it.alarm) s += ', with an alarm';
  else if (it.reminder && !it.fixedTime) s += ', I will remind you';
  if (it.priority === 'URGENT' || it.priority === 'HIGH') s += ', marked ' + pri(it.priority).label.toLowerCase();
  return s;
}
/* ---- building tasks ---- */
function vcMakeTask(it) {
  const id = Date.now() + Math.random().toString(16).slice(2);
  const hasTime = it.reminder || it.fixedTime;
  return plTag({ id, done: false, completedAt: null, createdAt: Date.now(), updatedAt: Date.now(), notifiedAt: null,
    nextSpawned: false, seriesId: null, title: it.title, notes: '', category: it.category, priority: it.priority,
    estimate: it.estimate || 30, startDate: null, due: it.due, fixedTime: it.fixedTime, repeat: '',
    reminder: it.reminder, reminderDate: null, milestoneId: null, subs: [],
    alarm: !!(it.alarm && hasTime) });
}
function vcOpenPool() {
  const today = todayStr();
  return tasks.filter(t => !t.done && t.due && t.due <= offsetDate(today, 1))
    .concat(tasks.filter(t => !t.done && (!t.due || t.due > offsetDate(today, 1))));
}
function vcResolveWhen(when) {
  const it = parseTaskUtterance('x ' + when, new Date());
  return it.dueExplicit ? it.due : null;
}

/* ---- UI ---- */
const vcEl = document.getElementById('vc');
const vcStatus = document.getElementById('vcStatus');
const vcText = document.getElementById('vcText');
const vcItemsEl = document.getElementById('vcItems');
const vcActions = document.getElementById('vcActions');
const setVcStatus = (s, listening) => { vcStatus.textContent = s; vcEl.classList.toggle('listening', !!listening); document.getElementById('vcOrb').setAttribute('aria-label', listening ? 'Pause listening' : 'Listen'); };

function vcChips(it) {
  const c = [];
  const d = it.due || todayStr(), t = todayStr();
  c.push(d === t ? 'Today' : d === offsetDate(t, 1) ? 'Tomorrow' : fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' }));
  if (it.fixedTime) c.push(vcClock(it.fixedTime));
  if (it.reminder) c.push((it.alarm ? '⏰ ' : '🔔 ') + vcClock(it.reminder));
  else if (it.alarm && it.fixedTime) c.push('⏰ alarm');
  if (it.priority !== 'MEDIUM') c.push(pri(it.priority).label);
  c.push(cat(it.category).label);
  if (it.estimate) c.push(it.estimate + ' min');
  return c.map(x => `<span class="vc-chip">${esc(x)}</span>`).join('');
}
/* What the words mean so far: one command to ARC ("mark ... done"), or tasks to create. */
function vcPlan(text) {
  if (vcSplit(text).length === 1) {
    const cmd = parseCommand(text);
    if (cmd.intent === 'complete' || cmd.intent === 'move') {
      cmd.matches = vcMatch(cmd.query, vcOpenPool());
      if (cmd.intent === 'move') cmd.to = vcResolveWhen(cmd.when);
      if (cmd.matches.length && (cmd.intent === 'complete' || cmd.to)) return { cmd };      // no such task: it is a new one
      if (cmd.intent === 'complete') return { cmd };
    } else if (cmd.intent === 'moveAll') { cmd.to = vcResolveWhen(cmd.when); if (cmd.to) return { cmd }; }
    else if (cmd.intent !== 'add') return { cmd };
  }
  return { items: parseMany(text) };
}
const vcCmdLabel = c => c.intent === 'complete' ? (c.matches.length ? 'Mark as done: ' + c.matches[0].t.title : 'No open task like \u201c' + c.query + '\u201d')
  : c.intent === 'move' ? 'Move ' + c.matches[0].t.title + ' ' + vcDay(c.to) : c.intent === 'moveAll' ? 'Move everything open today ' + vcDay(c.to)
  : c.intent === 'query' ? 'Tell me my tasks' : c.intent === 'brief' ? 'Start the ' + c.mode + ' brief' : 'Close without adding anything';
/* Shows the tasks while the person is still talking, so mistakes are seen before Done. */
function vcRender() {
  const text = vcText.value.trim(), plan = text ? vcPlan(text) : { items: [] }, n = plan.items ? plan.items.length : 0;
  document.querySelector('.vc-hint').hidden = !!text;
  vcItemsEl.innerHTML = plan.cmd ? `<div class="vc-item"><div class="vc-title">${esc(vcCmdLabel(plan.cmd))}</div></div>`
    : (n ? `<div class="vc-count">${n === 1 ? '1 task' : n + ' tasks'}</div>` : '') + plan.items.map(it => `<div class="vc-item"><div class="vc-title">${esc(it.title)}</div><div class="vc-chips">${vcChips(it)}</div></div>`).join('');
  vcItemsEl.scrollTop = vcItemsEl.scrollHeight;
  const ask = n && gtReady() && (prefs.gtDest || 'ask') === 'ask' && !plan.items.some(x => x.dest);
  vcActions.innerHTML = `<button type="button" class="alarm-btn primary" data-vc="done"${text || Dictate.active() ? '' : ' disabled'}>Done${n ? ' \u00b7 add ' + (n === 1 ? '1 task' : n + ' tasks') : ''}</button>` +
    (ask ? '<button type="button" class="alarm-btn text" data-vc="both">Add to Google Tasks too</button>' : '') +
    (text ? '<button type="button" class="alarm-btn text" data-vc="clear">Clear and start again</button>' : '');
}
function vcListen() {
  Speech.stop(); vc.active = true;
  setVcStatus('Starting the microphone\u2026');
  Dictate.start({ text: vcText.value,
    onReady: () => setVcStatus('Listening. Take your time, then press Done.', true),
    onText: t => { vcText.value = t; vcText.scrollTop = vcText.scrollHeight; vcRender(); },
    onEnd: err => { setVcStatus((LS_ERR[err] || LS_ERR.failed) + (vcText.value.trim() && err !== 'unsupported' ? ' Your words are kept. Tap the microphone to go on.' : '')); vcRender(); } });
  vcRender();
}
async function vcPause() {
  if (!Dictate.active() || vc.busy) return;
  const run = vc.run; setVcStatus('Paused. Tap the microphone to go on.');
  await Dictate.stop();
  if (run === vc.run && vcEl.classList.contains('open') && !Dictate.active()) vcRender();
}
function openVoice(text) {
  history.pushState({ modal: 'voice', layer: 2 }, '', location.href);
  vc.run++; vc.busy = false; vcText.value = typeof text === 'string' ? text : '';
  vcEl.classList.add('open');
  if (typeof text === 'string') { vc.active = true; setVcStatus('Paused. Tap the microphone to go on.'); vcRender(); } else vcListen();
}
function closeVoice(fromPop) {
  const left = vcText.value.trim();
  vc.run++; vc.active = false; vc.busy = false; vcAbort(); vcText.value = ''; vcText.blur();
  vcEl.classList.remove('open', 'listening');
  if (left) showUndo('Closed without adding', () => openVoice(left), 10000);
  if (!fromPop && history.state && history.state.modal === 'voice') { window._synthBack = true; setTimeout(() => { window._synthBack = false; }, 700); history.back(); }
}

function vcCommit(items, dest) {
  const made = items.map(vcMakeTask), ids = new Set(made.map(t => t.id)), both = dest === 'both' && gtReady(), n = made.length;
  if (both) made.forEach(t => { t.gtPending = true; });
  tasks.push(...made); save(); render();
  showUndo((n === 1 ? 'Task' : n + ' tasks') + ' added' + (both ? ', sending to Google Tasks' : ''), both ? null : () => { tasks = tasks.filter(t => !ids.has(t.id)); save(); render(); }, 10000);
  if (both) (async () => {
    for (const t of made) { try { await gtPush(t); } catch { showUndo('Google Tasks could not be reached. ARC will try again later.', null); return; } }
  })();
  const line = n === 1 ? 'Added. ' + vcSpeakItem(items[0]) + '.' : 'Added ' + n + ' tasks.';
  cloudSay(line, () => vcEl.classList.contains('open')).then(ok => { if (!ok && !vcEl.classList.contains('open')) Speech.speak(line); });
}

/* Done: take the last words, then do what was said. */
async function vcDone(both) {
  if (vc.busy) return;
  vc.busy = true; const run = vc.run;
  try {
    setVcStatus('Finishing\u2026');
    await Dictate.stop();
    if (run !== vc.run) return;
    const text = vcText.value.trim();
    if (!text) { setVcStatus('I did not hear anything. Tap the microphone to try again.'); vcRender(); return; }
    const plan = vcPlan(text);
    if (plan.cmd) { await vcHandle(plan.cmd, () => run === vc.run && vc.active); return; }
    let items = plan.items;
    if (prefs.cloudNLU) { setVcStatus('Thinking\u2026'); items = await cloudParse(text) || items; if (run !== vc.run) return; }
    if (!items.length) { setVcStatus('I could not find a task in that. Correct the words, or tap the microphone to go on.'); vcRender(); return; }
    const said = items.find(x => x.dest);
    vcText.value = ''; closeVoice();
    vcCommit(items, both ? 'both' : said ? said.dest : prefs.gtDest === 'both' ? 'both' : 'arc');
  } catch (e) { logErr(e); setVcStatus('Something went wrong. Your words are kept. Press Done to try again.'); }
  finally { if (run === vc.run) vc.busy = false; }
}

/* A command instead of a task. The answer is shown and spoken; the screen stays open for the next one. */
async function vcHandle(cmd, live) {
  const today = todayStr();
  const answer = async line => { vcText.value = ''; vcRender(); setVcStatus(line); await say(line); };
  if (cmd.intent === 'cancel' || cmd.intent === 'done') { vcText.value = ''; closeVoice(); return; }
  if (cmd.intent === 'brief') { vcText.value = ''; closeVoice(); startBrief(cmd.mode); return; }

  if (cmd.intent === 'query') {
    let line;
    if (cmd.when === 'next') {
      const plan = planDay(today), now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
      const b = plan.blocks.find(x => !x.lunch && x.fixed && x.end > nowMin) || plan.blocks.find(x => !x.lunch && !x.fixed);
      line = b && !b.fixed ? 'Nothing else has a set time. You could do ' + b.task.title + '.' : b ? 'Next is ' + b.task.title + ' at ' + fmtTime(Math.floor(b.start / 60), b.start % 60).replace(':00', '') + '.' : 'Nothing else is scheduled today.';
    } else {
      const day = cmd.when === 'tomorrow' ? offsetDate(today, 1) : today;
      const open = tasks.filter(t => t.due === day && !t.done).sort((a, b) => pri(b.priority).weight - pri(a.priority).weight);
      line = !open.length ? 'You have nothing open ' + vcDay(day) + '.'
        : open.length + (open.length === 1 ? ' task' : ' tasks') + ' open ' + vcDay(day) + ': ' + open.slice(0, 5).map(t => t.title).join(', ') + (open.length > 5 ? ', and more' : '') + '.';
    }
    return answer(line);
  }

  if (cmd.intent === 'moveAll') {
    const to = cmd.to;
    const open = tasks.filter(t => !t.done && t.due === today);
    if (!open.length) return answer('Nothing is open today.');
    const prev = open.map(t => [t, t.due]);
    open.forEach(t => { t.due = to; t.updatedAt = Date.now(); if (t.gtaskId && gtReady()) gtCall('gtDue', { id: t.gtaskId, due: to }).catch(() => {}); });
    save(); render();
    showUndo(open.length + ' moved', () => { prev.forEach(([t, d]) => { t.due = d; }); save(); render(); });
    const line = 'Moved ' + open.length + (open.length === 1 ? ' task ' : ' tasks ') + vcDay(to) + '.';
    return answer(line);
  }

  if (cmd.intent === 'complete' || cmd.intent === 'move') {
    const matches = cmd.matches;
    if (!matches.length) return answer('I could not find a task like ' + cmd.query + '.');
    let pick = matches[0].t;
    if (matches.length > 1 && matches[0].score - matches[1].score < 0.15) {
      const a = matches[0].t, b = matches[1].t;
      setVcStatus('Which one?');
      const two = [a, b];
      vcActions.innerHTML = two.map((t, i) => `<button type="button" class="alarm-btn ghost" data-vcpick="${i}">${esc(t.title)}</button>`).join('');
      say('Did you mean ' + a.title + ', or ' + b.title + '?');
      pick = two[await new Promise(res => vcActions.querySelectorAll('[data-vcpick]').forEach(x => x.addEventListener('click', () => res(Number(x.dataset.vcpick)))))];
      if (!live()) return;
    }
    if (cmd.intent === 'complete') {
      if (!pick.done) { toggleTask(pick.id); if (pick.gtaskId && gtReady()) gtCall('gtDone', { id: pick.gtaskId }).catch(() => {}); }
      const left = tasks.filter(t => t.due === today && !t.done).length;
      const line = vcPick(['Nice. ', 'Done. ', 'Good. ']) + pick.title + ' is ticked off. ' + (left ? left + ' left today.' : 'That is everything for today.');
      return answer(line);
    }
    const to = cmd.to;
    const was = pick.due;
    pick.due = to; pick.updatedAt = Date.now(); save(); render();
    if (pick.gtaskId && gtReady()) gtCall('gtDue', { id: pick.gtaskId, due: to }).catch(() => {});
    showUndo('Moved "' + pick.title + '"', () => { pick.due = was; save(); render(); });
    const line = 'Moved ' + pick.title + ' ' + vcDay(to) + '.';
    return answer(line);
  }
}

(function () {                                    // long-press the + button to talk instead of type
  const fab = document.getElementById('fab'); let tm = null;
  const cancel = () => { clearTimeout(tm); tm = null; };
  fab.addEventListener('pointerdown', () => { cancel(); tm = setTimeout(() => { window._fabLong = true; if (navigator.vibrate) navigator.vibrate(15); if (!vcEl.classList.contains('open')) openVoice(); }, 520); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => fab.addEventListener(ev, cancel));
  fab.addEventListener('contextmenu', e => e.preventDefault());
})();
document.getElementById('vcClose').addEventListener('click', () => closeVoice());
document.getElementById('vcOrb').addEventListener('click', () => { if (vc.busy) return; if (Dictate.active()) vcPause(); else vcListen(); });
vcText.addEventListener('focus', vcPause);                  // typing and listening at once would overwrite each other
vcText.addEventListener('input', vcRender);
vcText.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); vcText.blur(); vcDone(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) vcPause(); });
vcActions.addEventListener('click', e => {
  const b = e.target.closest('[data-vc]'); if (!b) return;
  if (b.dataset.vc === 'clear') { if (vc.busy) return; Dictate.cancel(); vcText.value = ''; vcListen(); return; }
  vcDone(b.dataset.vc === 'both');
});
document.getElementById('vcSettings').addEventListener('click', () => { closeVoice(); setTimeout(openGTSettings, 300); });

/* ---- Google Tasks settings ---- */
function openGTSettings() {
  history.pushState({ modal: 'editor', layer: 2 }, '', location.href);
  const dest = prefs.gtDest || 'ask';
  const chip = (v, l) => `<button type="button" class="chip ${dest === v ? 'on' : ''}" data-gtdest="${v}">${l}</button>`;
  sheet.innerHTML = `
    <div class="sheet-handle"></div>
    <div class="sheet-head"><div class="sheet-title">Google Tasks</div>
      <button type="button" class="icon-btn" id="gtClose" style="color:var(--ivory-dim)" aria-label="Close">✕</button></div>
    <p class="al-note">Choose where new tasks go. ARC always keeps them; Google Tasks is optional, per task.</p>
    <div class="field-label">When I add a task</div>
    <div class="chip-row" id="gtDestRow" style="flex-wrap:wrap">${chip('ask', 'Ask me each time')}${chip('arc', 'ARC only')}${chip('both', 'ARC + Google Tasks')}</div>
    <div class="field-label">Optional upgrades</div>
    <div class="chip-row" id="gtUpRow" style="flex-wrap:wrap">
      <button type="button" class="chip ${prefs.cloudVoice ? 'on' : ''}" data-up="cloudVoice">Natural voice</button>
      <button type="button" class="chip ${prefs.cloudNLU ? 'on' : ''}" data-up="cloudNLU">Smarter understanding</button>
    </div>
    <p class="al-note">These need your own Azure speech key and Anthropic key added in Apps Script (listed in the script's comments). Off by default; the phone's own voice and the built-in parser work without them.</p>
    <div class="field-label">Private key (protects sync, calendar, news and Google Tasks)</div>
    <input type="password" id="gtTok" placeholder="Paste the key you set in Apps Script" value="${esc(gtToken())}" autocomplete="off" style="font-size:14px">
    <button type="button" class="ghost-btn" id="gtTest">Save and test connection</button>
    <div id="gtMsg" class="al-note" style="min-height:20px"></div>
    <div class="field-label">One-time setup (3 minutes)</div>
    <p class="al-note">1. Open your Apps Script project, paste the updated <b>apps-script.gs</b>.<br>
      2. Left side → <b>Services (+)</b> → add <b>Google Tasks API</b>.<br>
      3. <b>Project Settings → Script properties</b> → add <b>ARC_TOKEN</b> with any long random phrase. This also locks your Sheet sync so strangers cannot read or change it.<br>
      4. <b>Deploy → Manage deployments → New version</b>, approve the new permission.<br>
      5. Paste the same phrase above and test.</p>`;
  sheet.querySelector('#gtClose').addEventListener('click', () => closeEditor());
  sheet.querySelector('#gtDestRow').addEventListener('click', e => {
    const b = e.target.closest('[data-gtdest]'); if (!b) return;
    prefs.gtDest = b.dataset.gtdest; savePrefs();
    sheet.querySelectorAll('#gtDestRow .chip').forEach(c => c.classList.toggle('on', c === b));
  });
  sheet.querySelector('#gtUpRow').addEventListener('click', e => {
    const b = e.target.closest('[data-up]'); if (!b) return;
    prefs[b.dataset.up] = !prefs[b.dataset.up]; b.classList.toggle('on', !!prefs[b.dataset.up]); cloudVoiceDead = false; savePrefs();
  });
  sheet.querySelector('#gtTest').addEventListener('click', async () => {
    const msg = sheet.querySelector('#gtMsg');
    localStorage.setItem('arc.gtToken', sheet.querySelector('#gtTok').value.trim());
    msg.textContent = 'Testing…';
    try { await gtCall('gtPing'); msg.style.color = 'var(--sage)'; msg.textContent = 'Connected. Your Google Tasks list is reachable.'; gtFlush(); }
    catch (err) { msg.style.color = 'var(--terracotta)'; msg.textContent = /key|token/i.test(err.message) ? err.message : 'Could not connect: ' + err.message + '. Check steps 1 to 4.'; }
  });
  overlay.classList.add('open'); sheet.classList.add('open');
}
