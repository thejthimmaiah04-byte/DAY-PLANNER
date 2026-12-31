/* ================= Voice assistant =================
   Tap the mic, talk. Phrases are understood on-device by a rule-based parser (instant, free,
   works offline once speech is transcribed). Chrome transcribes speech via Google's service,
   so the microphone needs internet. Every action is read back before it is saved. */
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
  take(/\b(?:with (?:an? )?alarm|set (?:an? )?alarm(?: for)?|alarm|ring me|wake me(?: up)?)\b/i, () => { it.alarm = true; });
  if (/\bremind me\b|\breminder\b/i.test(s)) it.wantsReminder = true;

  // date
  const setDue = (d) => { it.due = d; it.dueExplicit = true; };
  let dm;
  if (take(/\bday after tomorrow\b/i, () => setDue(offsetDate(today, 2)))) {}
  else if (take(/\btomorrow\b/i, () => setDue(offsetDate(today, 1)))) {}
  else if (take(/\b(?:today|tonight|this (?:morning|afternoon|evening))\b/i, () => setDue(today))) {}
  else if (take(/\bthis weekend\b/i, () => { const d = (6 - now.getDay() + 7) % 7; setDue(offsetDate(today, d)); })) {}
  else if (take(/\bin (\d+) (days?|weeks?)\b/i, m => setDue(offsetDate(today, Number(m[1]) * (/^w/i.test(m[2]) ? 7 : 1))))) {}
  else if (take(new RegExp('\\b(?:on |next |this |coming )?(' + VC_WEEKDAYS.join('|') + ')\\b', 'i'), m => {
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
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const parts = t.split(new RegExp('\\s*(?:\\band then\\b|\\bthen\\b|\\balso\\b|\\bafter that\\b|\\bplus\\b|\\band\\s+(?=(?:' + VC_VERBS + ')\\b)|;|\\.(?=\\s|$))\\s*', 'i')).filter(x => x && x.trim());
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
  const items = vcSplit(text).map(p => parseTaskUtterance(p, now)).filter(x => x.title);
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
  if (/\b(wrap up|wrap-up|end of (the )?day|evening brief|close (out )?(the |my )?day)\b/.test(l)) return { intent: 'brief', mode: 'evening' };
  if (/\b(brief me|morning brief|daily brief|good morning|start (my )?brief)\b/.test(l)) return { intent: 'brief', mode: 'morning' };
  if ((m = l.match(/^(?:please )?(?:push|move|postpone|shift|reschedule)\s+(?:everything|all(?: my)?(?: (?:pending|unfinished|remaining|open|today'?s))?(?: tasks)?)\s+(?:to|until|till|for)\s+(.+)$/)))
    return { intent: 'moveAll', when: m[1] };
  if ((m = l.match(/^(?:please )?(?:move|push|postpone|reschedule|shift)\s+(.+?)\s+(?:to|until|till|for)\s+(.+)$/)))
    return { intent: 'move', query: m[1], when: m[2] };
  if ((m = l.match(/^(?:please )?(?:mark|tick|check|cross)(?: off)?\s+(.+?)(?:\s+as)?(?:\s+(?:done|complete|completed|finished))?$/)) && !/^(?:it|that)$/.test(m[1]))
    return { intent: 'complete', query: m[1] };
  if ((m = l.match(/^(?:i(?:'ve| have)? )?(?:finished|completed|done with|just finished|done)\s+(.+)$/)))
    return { intent: 'complete', query: m[1] };
  if ((m = l.match(/^(?:please )?(?:complete|finish)\s+(.+)$/))) return { intent: 'complete', query: m[1] };
  if (/\b(what'?s|what is|what do i|how many|tell me|read|list|show)\b/.test(l) && /\b(next|left|remaining|pending|today|tomorrow|agenda|schedule|plan|on my)\b/.test(l))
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
const vc = { run: 0, active: false, items: [], dest: 'ask' };
let vcRec = null;
function say(text) {
  return new Promise(async resolve => {
    if (await cloudSay(text, () => !vc.active)) return resolve();
    if (!('speechSynthesis' in window)) return resolve();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice(); if (v) u.voice = v;
    u.rate = prefs.rate || 0.95; u.pitch = 1;
    const guard = setTimeout(resolve, 3000 + text.length * 90);
    u.onend = u.onerror = () => { clearTimeout(guard); resolve(); };
    speechSynthesis.speak(u);
  });
}
/* Inside the Android app the web view has no speech recognition, so use the phone's own engine. */
async function nativeListen(ms, onInterim) {
  const SR = window.Capacitor.Plugins.SpeechRecognition;
  try {
    let p = await SR.checkPermissions(); if (p.speechRecognition !== 'granted') p = await SR.requestPermissions();
    if (p.speechRecognition !== 'granted') return { error: 'not-allowed' };
    return await new Promise(async resolve => {
      let last = '', done = false, tm = null, subs = [];
      const finish = async v => { if (done) return; done = true; clearTimeout(tm); subs.forEach(s => { try { s.remove(); } catch (e) { logErr(e); } }); try { await SR.stop(); } catch (e) { logErr(e); } resolve(v); };
      const arm = n => { clearTimeout(tm); tm = setTimeout(() => finish({ text: last.trim() || null }), n); };
      subs.push(await SR.addListener('partialResults', d => { const t = (d.matches && d.matches[0]) || ''; if (t) { last = t; if (onInterim) onInterim(t); arm(2500); } }));
      subs.push(await SR.addListener('listeningState', d => { if (d.status === 'stopped') finish({ text: last.trim() || null }); }));
      arm(ms);
      try { await SR.start({ language: 'en-IN', maxResults: 1, partialResults: true, popup: false }); } catch (e) { finish({ error: String(e) }); }
    });
  } catch (e) { return { error: String(e) }; }
}
function listen(ms, onInterim) {
  if (typeof isNative === 'function' && isNative() && window.Capacitor.Plugins && window.Capacitor.Plugins.SpeechRecognition) return nativeListen(ms, onInterim);
  return new Promise(resolve => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return resolve({ unsupported: true });
    const r = new SR();
    r.lang = 'en-IN'; r.interimResults = true; r.maxAlternatives = 1; r.continuous = false;
    let final = '', done = false, tm = null;
    const finish = v => { if (done) return; done = true; clearTimeout(tm); try { r.abort(); } catch (e) { logErr(e); } if (vcRec === r) vcRec = null; resolve(v); };
    const arm = n => { clearTimeout(tm); tm = setTimeout(() => finish({ text: final.trim() || null }), n); };
    r.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const tr = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += tr + ' '; else interim += tr;
      }
      if (onInterim) onInterim((final + interim).trim());
      arm(4000);
    };
    r.onerror = e => finish({ error: e.error, text: final.trim() || null });
    r.onend = () => finish({ text: final.trim() || null });
    vcRec = r; arm(ms);
    try { r.start(); } catch (e) { finish({ error: String(e) }); }
  });
}
const vcAbort = () => { try { if (isNative() && window.Capacitor.Plugins.SpeechRecognition) window.Capacitor.Plugins.SpeechRecognition.stop(); } catch (e) { logErr(e); } try { if (vcRec) vcRec.abort(); } catch (e) { logErr(e); } try { speechSynthesis.cancel(); } catch (e) { logErr(e); } try { if (cloudAudio) cloudAudio.pause(); } catch (e) { logErr(e); } };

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
function vcReply(text) {                 // classify a short spoken answer
  const l = String(text || '').toLowerCase().replace(/[.!?,]/g, '').trim();
  if (!l) return 'none';
  if (/\b(both|also google|google too|with google|and google|to google|google tasks)\b/.test(l) && !/\b(no|not|don'?t|without)\b/.test(l)) return 'both';
  if (/^(no|nope|nah|not now|only here|just here|arc only|only arc|don'?t|no thanks|no google|without google|just arc)\b/.test(l)) return 'no';
  if (/^(yes|yeah|yep|yup|sure|ok|okay|please|do it|go ahead|confirm|add it|correct|right|that'?s right|sounds good|perfect)\b/.test(l)) return 'yes';
  if (/^(cancel|discard|stop|never ?mind|forget it|scrap that|delete that)\b/.test(l)) return 'cancel';
  return 'other';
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
const setVcStatus = (s, listening) => { vcStatus.textContent = s; vcEl.classList.toggle('listening', !!listening); };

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
function vcRender() {
  vcItemsEl.innerHTML = vc.items.length
    ? vc.items.map(it => `<div class="vc-item"><div class="vc-title">${esc(it.title)}</div><div class="vc-chips">${vcChips(it)}</div></div>`).join('')
    : '';
  const gt = gtReady();
  if (!vc.items.length) { vcActions.innerHTML = ''; return; }
  const ask = gt && vc.dest === 'ask';
  vcActions.innerHTML = ask
    ? `<button type="button" class="alarm-btn primary" data-vcadd="arc">Add to ARC</button>
       <button type="button" class="alarm-btn primary" data-vcadd="both">Add + Google Tasks</button>
       <button type="button" class="alarm-btn text" data-vcadd="cancel">Cancel</button>`
    : `<button type="button" class="alarm-btn primary" data-vcadd="${gt && vc.dest === 'both' ? 'both' : 'arc'}">Add${gt && vc.dest === 'both' ? ' + Google Tasks' : ''}</button>
       <button type="button" class="alarm-btn text" data-vcadd="cancel">Cancel</button>`;
}

function openVoice() {
  history.pushState({ modal: 'voice', layer: 2 }, '', location.href);
  vc.items = []; vcText.value = ''; vcRender();
  vcEl.classList.add('open');
  vcStart();
}
function closeVoice(fromPop) {
  vc.run++; vc.active = false; vcAbort();
  vcEl.classList.remove('open', 'listening');
  if (!fromPop && history.state && history.state.modal === 'voice') { window._synthBack = true; setTimeout(() => { window._synthBack = false; }, 700); history.back(); }
}

async function vcCommit(dest) {
  const items = vc.items; if (!items.length) return 0;
  const made = items.map(vcMakeTask);
  if (dest === 'both' && gtReady()) made.forEach(t => { t.gtPending = true; });
  tasks.push(...made); save(); render();
  let failed = 0;
  if (dest === 'both' && gtReady()) for (const t of made) { try { await gtPush(t); } catch { failed++; } }
  vc.items = []; vcRender();
  return failed;
}

/* One utterance in, one reaction out. Resolves true to keep the conversation going. */
async function vcHandle(text, opts) {
  const run = vc.run, typed = opts && opts.typed;
  const live = () => run === vc.run && vc.active;
  const cmd = parseCommand(text);
  const today = todayStr();

  if (cmd.intent === 'cancel' || cmd.intent === 'done') {
    vc.items = []; vcRender();
    if (cmd.intent === 'done') { await say('Alright.'); return false; }
    await say(vcPick(['No problem.', 'Okay, dropped.'])); return true;
  }
  if (cmd.intent === 'brief') { closeVoice(); startBrief(cmd.mode); return false; }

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
    setVcStatus(line); await say(line); return live();
  }

  if (cmd.intent === 'moveAll') {
    const to = vcResolveWhen(cmd.when);
    if (!to) { await say('Move them to when? Try tomorrow, or a weekday.'); return live(); }
    const open = tasks.filter(t => !t.done && t.due === today);
    if (!open.length) { await say('Nothing is open today.'); return live(); }
    const prev = open.map(t => [t, t.due]);
    open.forEach(t => { t.due = to; t.updatedAt = Date.now(); if (t.gtaskId && gtReady()) gtCall('gtDue', { id: t.gtaskId, due: to }).catch(() => {}); });
    save(); render();
    showUndo(open.length + ' moved', () => { prev.forEach(([t, d]) => { t.due = d; }); save(); render(); });
    const line = 'Moved ' + open.length + (open.length === 1 ? ' task ' : ' tasks ') + vcDay(to) + '.';
    setVcStatus(line); await say(line); return live();
  }

  if (cmd.intent === 'complete' || cmd.intent === 'move') {
    const matches = vcMatch(cmd.query, vcOpenPool());
    if (!matches.length) { const l = 'I could not find a task like ' + cmd.query + '.'; setVcStatus(l); await say(l); return live(); }
    let pick = matches[0].t;
    if (matches.length > 1 && matches[0].score - matches[1].score < 0.15) {
      const a = matches[0].t, b = matches[1].t;
      setVcStatus('Which one?'); await say('Did you mean ' + a.title + ', or ' + b.title + '?');
      if (typed || !live()) return live();
      const r = await listen(7000); if (!live()) return false;
      const ans = (r.text || '').toLowerCase();
      if (!ans) return false;
      const sa = vcMatch(ans, [a]).length ? 1 : 0, sb = vcMatch(ans, [b]).length ? 1 : 0;
      if (sa && !sb || /\b(first|former|one)\b/.test(ans) && !sb) pick = a;
      else if (sb && !sa || /\b(second|latter|two)\b/.test(ans)) pick = b;
      else { await say('Sorry, I did not get that.'); return live(); }
    }
    if (cmd.intent === 'complete') {
      if (!pick.done) { toggleTask(pick.id); if (pick.gtaskId && gtReady()) gtCall('gtDone', { id: pick.gtaskId }).catch(() => {}); }
      const left = tasks.filter(t => t.due === today && !t.done).length;
      const line = vcPick(['Nice. ', 'Done. ', 'Good. ']) + pick.title + ' is ticked off. ' + (left ? left + ' left today.' : 'That is everything for today.');
      setVcStatus(line); await say(line); return live();
    }
    const to = vcResolveWhen(cmd.when);
    if (!to) { await say('Move it to when? Try tomorrow, or a weekday.'); return live(); }
    const was = pick.due;
    pick.due = to; pick.updatedAt = Date.now(); save(); render();
    if (pick.gtaskId && gtReady()) gtCall('gtDue', { id: pick.gtaskId, due: to }).catch(() => {});
    showUndo('Moved "' + pick.title + '"', () => { pick.due = was; save(); render(); });
    const line = 'Moved ' + pick.title + ' ' + vcDay(to) + '.';
    setVcStatus(line); await say(line); return live();
  }

  /* add */
  let items = null;
  if (prefs.cloudNLU) { setVcStatus('Thinking…'); items = await cloudParse(text); if (!live()) return false; }
  if (!items) { items = parseMany(text); const dd = items.find(x => x.dest); }
  if (!items.length) { setVcStatus('What is the task?'); await say('What is the task?'); return live(); }
  vc.items = items;
  const dest0 = items.find(x => x.dest);
  vc.dest = !gtReady() ? 'arc' : dest0 ? dest0.dest : (prefs.gtDest || 'ask');
  vcRender();
  const gt = gtReady();
  const readback = items.length === 1 ? vcPick(['Got it. ', 'Okay. ', 'Sure. ']) + vcSpeakItem(items[0])
    : vcPick(['Got ', 'Okay, ']) + items.length + ' things. ' + items.map(vcSpeakItem).join('. Then ');
  const q = gt && vc.dest === 'ask' ? 'Want ' + (items.length === 1 ? 'it' : 'them') + ' in Google Tasks too?'
          : vcPick(['Shall I add ' + (items.length === 1 ? 'it' : 'them') + '?', 'Should I save ' + (items.length === 1 ? 'it' : 'them') + '?']);
  setVcStatus('Check and confirm');
  await say(readback + '. ' + q);
  if (!live() || typed) return live();

  for (let attempt = 0; attempt < 2 && live(); attempt++) {
    setVcStatus('Listening for your answer…', true);
    const r = await listen(7000);
    if (!live()) return false;
    if (!r.text) return false;                       // silence: leave the card for the buttons
    const k = vcReply(r.text);
    if (k === 'cancel') { vc.items = []; vcRender(); await say('Cancelled.'); return true; }
    if (k === 'yes' || k === 'no' || k === 'both') {
      const dest = vc.dest === 'both' || k === 'both' ? 'both' : (gt && vc.dest === 'ask' && k === 'yes') ? 'both' : 'arc';
      const n = items.length, failed = await vcCommit(dest);
      const line = vcPick(['Done.', 'Added.', 'All set.']) + (dest === 'both' && !failed ? ' It is in Google Tasks too.' : '') +
        (failed ? ' I could not reach Google Tasks, so ' + (n === 1 ? 'it is' : 'they are') + ' saved here and I will try again later.' : '');
      setVcStatus(line); await say(line + ' ' + vcPick(['Anything else?', 'What else?'])); return live();
    }
    // a correction such as "make it urgent" or "change it to tomorrow at 5"
    const fix = parseTaskUtterance(r.text.replace(/^(?:change|make|set|move)\s+(?:it|that|them)?\s*(?:to|for)?\s*/i, 'x '), new Date());
    if (items.length === 1 && (fix.dueExplicit || fix.fixedTime || fix.reminder || fix.priority !== 'MEDIUM' || fix.alarm)) {
      const it = items[0];
      if (fix.dueExplicit) it.due = fix.due;
      if (fix.fixedTime) it.fixedTime = fix.fixedTime;
      if (fix.reminder) it.reminder = fix.reminder;
      if (fix.alarm) it.alarm = true;
      if (fix.priority !== 'MEDIUM') it.priority = fix.priority;
      vcRender(); await say(vcPick(['Changed. ', 'Okay, ']) + vcSpeakItem(it) + '. ' + q); continue;
    }
    vc.items = []; vcRender();
    return vcHandle(r.text, opts);                   // treat as a brand new command
  }
  return false;
}

async function vcStart() {
  const run = ++vc.run; vc.active = true;
  vcAbort();
  let first = true;
  while (vc.run === run && vc.active) {
    setVcStatus('Listening…', true);
    const r = await listen(first ? 10000 : 7000, txt => { vcText.value = txt; });
    if (vc.run !== run) return;
    if (r.unsupported) { setVcStatus('This browser cannot hear you. Type it below, or open ARC in Chrome.'); return; }
    if (r.error === 'not-allowed' || r.error === 'service-not-allowed') { setVcStatus('Microphone is blocked. Allow it in your browser site settings, or type below.'); return; }
    if (r.error === 'network') { setVcStatus('Speech needs an internet connection. Type below instead.'); return; }
    if (!r.text) {
      if (first) { first = false; setVcStatus('I did not catch that. Tap the mic to try again.'); return; }
      closeVoice(); return;                          // nothing more to add
    }
    first = false; vcText.value = r.text;
    let more;
    try { more = await vcHandle(r.text); } catch (e) { console.error('voice', e); setVcStatus('Something went wrong. Please try again.'); return; }
    if (vc.run !== run) return;
    if (!more) { if (!vc.items.length) closeVoice(); else setVcStatus('Tap a button to confirm'); return; }
    if (!vc.items.length) vcText.value = '';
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
document.getElementById('vcOrb').addEventListener('click', () => { if (vcEl.classList.contains('open')) { vcAbort(); vc.items = []; vcRender(); vcText.value = ''; vcStart(); } });
vcEl.addEventListener('click', e => { if (e.target === vcEl) closeVoice(); });
vcText.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.shiftKey) return;
  e.preventDefault();
  const txt = vcText.value.trim(); if (!txt) return;
  const run = ++vc.run; vc.active = true; vcAbort();
  vcHandle(txt, { typed: true }).catch(err => console.error(err));
});
vcActions.addEventListener('click', async e => {
  const b = e.target.closest('[data-vcadd]'); if (!b) return;
  const k = b.dataset.vcadd;
  vc.run++; vcAbort();
  if (k === 'cancel') { vc.items = []; vcRender(); closeVoice(); return; }
  const n = vc.items.length, failed = await vcCommit(k);
  closeVoice();
  showUndo(n + (n === 1 ? ' task' : ' tasks') + ' added' + (k === 'both' && !failed ? ' to Google Tasks too' : '') + (failed ? ' (Google Tasks unreachable, will retry)' : ''), null);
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
