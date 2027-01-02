// node --test tests/run.test.js      Checks the parts where a mistake would lose data.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..'), web = path.join(root, 'web');
const read = f => fs.readFileSync(path.join(web, f), 'utf8');
const fn = (src, n) => { const i = src.search(new RegExp('^(async )?function ' + n + '\\(', 'm')); assert(i >= 0, n); return src.slice(i, src.indexOf('\n}', i) + 2); };
const core = read('js/core.js'), shell = read('js/shell.js');

function app(cloud) {
  const store = {}, el = { setAttribute() {} };
  const c = vm.createContext({ console, setTimeout: () => 0, clearTimeout() {}, setInterval() {}, AbortController, URL, TypeError,
    localStorage: { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => delete store[k] },
    document: { getElementById: () => el, addEventListener() {}, hidden: false, activeElement: null }, window: { addEventListener() {} } });
  c.fetch = async (url, o) => ({ text: async () => cloud(o && o.method === 'POST' ? JSON.parse(o.body) : null) });
  c.__store = store;
  const a = core.indexOf('/* ---- Sync status:'), b = core.indexOf('const save = ');
  vm.runInContext(`var tasks=[],vision={},research=[],feedbackEntries=[],prefs={},SHEET_URL='https://x/exec',undo=null;
    var scheduleNotifications=()=>{},updateAppBadge=()=>{},queueNativeAlarms=()=>{},render=()=>{},showUndo=(m,f)=>{undo=f},applyHours=()=>{},sheetKey=()=>'k',keyed=u=>u,pruneOldCompletedRepeats=()=>{},todayStr=()=>'2026-12-31',toDateStr=()=>'',fmtDate=()=>'',plReady=()=>false;
    function logErr(){}\n` + fn(core, 'safeJSON') + '\n' + core.slice(a, b) + `\nfunction save(){const m=trackTaskChanges();storeLocal('meridian.tasks',tasks);if(m)cloudMark();}\n` + fn(shell, 'withUndo'), c);
  return { run: s => vm.runInContext(s, c), store };
}
const server = () => { const s = { v: 2, tasks: [], vision: {}, research: [], meta: {}, posts: 0, broken: false };
  return Object.assign(b => { if (!b) return JSON.stringify(s); if (s.broken) return '<html>Error</html>'; s.posts++; Object.assign(s, { tasks: b.tasks, vision: b.vision, research: b.research, meta: b.meta }); return '{"ok":true}'; }, { s }); };

test('a task deleted offline stays deleted, on both devices', async () => {
  const sv = server(), a = app(sv), b = app(sv);
  a.run("tasks.push({id:'x',title:'t'},{id:'y',title:'u'});save()"); await a.run('cloudSync()'); await b.run('cloudSync()');
  assert.equal(b.run('tasks.length'), 2);
  a.run("tasks=tasks.filter(t=>t.id!=='x');save()"); await a.run('cloudSync()'); await b.run('cloudSync()');
  assert.equal(a.run('tasks.map(t=>t.id).join()'), 'y'); assert.equal(b.run('tasks.map(t=>t.id).join()'), 'y'); assert.equal(sv.s.tasks.length, 1);
});
test('any change reaches the other device even if the code forgot a timestamp', async () => {
  const sv = server(), a = app(sv), b = app(sv);
  a.run("tasks.push({id:'x',due:'old',subs:[{done:false}]});save()"); await a.run('cloudSync()'); await b.run('cloudSync()');
  await new Promise(r => setTimeout(r, 5));
  a.run("tasks[0].due='new';tasks[0].subs[0].done=true;save()"); await a.run('cloudSync()'); await b.run('cloudSync()');
  assert.equal(b.run('tasks[0].due+tasks[0].subs[0].done'), 'newtrue');
});
test('a failed save is never shown as saved, and is sent later', async () => {
  const sv = server(), a = app(sv); sv.s.broken = true;
  a.run("tasks.push({id:'x'});save()"); await a.run('cloudSync()');
  assert.equal(a.run('cloudDirty'), true); assert.notEqual(a.run('syncErrors.cloud'), ''); assert.equal(a.store['arc.dirty'], '1');
  sv.s.broken = false; await a.run('cloudSync()');
  assert.equal(a.run('cloudDirty'), false); assert.equal(a.run('syncErrors.cloud'), ''); assert.equal(sv.s.tasks.length, 1);
});
test('two devices editing different tasks keep both edits', async () => {
  const sv = server(), a = app(sv), b = app(sv);
  a.run("tasks.push({id:'x',n:0},{id:'y',n:0});save()"); await a.run('cloudSync()'); await b.run('cloudSync()'); await new Promise(r => setTimeout(r, 5));
  a.run("tasks.find(t=>t.id==='x').n=1;save()"); b.run("tasks.find(t=>t.id==='y').n=2;save()");
  await a.run('cloudSync()'); await b.run('cloudSync()'); await a.run('cloudSync()');
  assert.equal(a.run("tasks.map(t=>t.id+t.n).sort().join()"), 'x1,y2');
});
test('nothing is uploaded when nothing changed; quick changes make one upload', async () => {
  const sv = server(), a = app(sv);
  a.run("tasks.push({id:'x'});save();tasks[0].t=1;save();cloudMark('prefs')"); await a.run('cloudSync()'); await a.run('cloudSync()'); assert.equal(sv.s.posts, 1);
});
test('newer vision wins over an older cloud copy', async () => {
  const sv = server(), a = app(sv); sv.s.vision = { statement: 'old' }; sv.s.meta = { stamps: { vision: 5 } };
  a.run("vision={statement:'mine'};cloudMark('vision')"); await a.run('cloudSync()'); assert.equal(sv.s.vision.statement, 'mine');
});
test('an old script is not sent more than one cell can hold', async () => {
  const sv = server(), a = app(sv); delete sv.s.v; a.run("tasks.push({id:'x',notes:'z'.repeat(50000)});save()"); await a.run('cloudSync()');
  assert.match(a.run('syncErrors.cloud'), /full/); assert.equal(sv.s.posts, 0);
});
test('undo puts back its own change and keeps what arrived meanwhile', () => {
  const a = app(server());
  a.run("tasks.push({id:'x',s:1},{id:'y',s:1},{id:'z'});save();withUndo('m',()=>{tasks[0].s=2;tasks=tasks.filter(t=>t.id!=='z')});tasks[1].s=9;undo()");
  assert.equal(a.run('JSON.stringify([tasks.map(t=>t.id+(t.s||""))])'), '[["x1","y9","z"]]'); assert.equal(a.run('delMap.z'), undefined);
});
test('damaged storage is kept for recovery', () => {
  const a = app(server()); a.store.k = '[{"id'; a.run("safeJSON('k',[])"); assert.equal(a.store['k.damaged'], '[{"id'); assert.equal(a.store.k, '[{"id');
});
test('the script stores more than one cell can hold and skips unchanged data', () => {
  const row = ['']; let writes = 0;
  const sheet = { getMaxColumns: () => row.length, insertColumnsAfter: (_, n) => { for (; n--;) row.push(''); },
    getRange: () => ({ getValues: () => [row.slice()], setValues: v => { writes++; v[0].forEach((x, i) => { assert(x.length <= 50000); row[i] = x; }); } }) };
  const c = vm.createContext({}); vm.runInContext(read('apps-script.gs').replace(/\r/g, ''), c); c.sheet = sheet; c.big = Array.from({ length: 900 }, (_, i) => ({ id: i, n: '='.repeat(150) }));
  assert.equal(vm.runInContext('writeCell(sheet,1,big)', c), true); assert.equal(vm.runInContext('JSON.stringify(readCell(sheet,1))===JSON.stringify(big)', c), true);
  assert.equal(vm.runInContext('writeCell(sheet,1,big)', c), false); assert.equal(writes, 1);
  vm.runInContext('writeCell(sheet,1,[1])', c); assert.equal(vm.runInContext('JSON.stringify(readCell(sheet,1))', c), '[1]');
});
test('service worker: alarm taps open the current page, also offline', async () => {
  const H = {}, cache = new Map(), O = 'https://a/DAY-PLANNER/web/', key = r => r.url || r;
  const c = vm.createContext({ URL, Promise, setTimeout, Response: { error: () => ({ v: 'error' }) }, Request: class { constructor(u) { this.url = u; } },
    caches: { open: async () => ({ put: async (r, x) => cache.set(key(r), x), addAll: async () => {} }), match: async r => cache.get(key(r)) } });
  c.self = { location: { origin: 'https://a', href: O + 'sw.js' }, addEventListener: (k, f) => H[k] = f }; vm.runInContext(read('sw.js'), c);
  const go = async (u, v) => { c.fetch = async () => { if (!v) throw 1; return { ok: true, v, clone() { return this; } }; }; let p; H.fetch({ request: { url: u, method: 'GET', mode: 'navigate' }, respondWith: x => p = x }); return (await p).v; };
  assert.equal(await go(O + '?alarm=morning', 'v1'), 'v1'); assert.equal(await go(O + '?alarm=morning', 'v2'), 'v2'); assert.equal(await go(O + '?alarm=evening&t=1', null), 'v2');
});
test('inside the PLANNER sheet: closed without a key, and only ARC_Data is ever written', () => {
  const tabs = { TASKS: 1, WEEK: 1 }, touched = new Set(); let token = null;
  const mk = n => { const row = {}; return { getName: () => n, hideSheet() { touched.add('hide ' + n); }, getMaxColumns: () => 1,
    getRange: r => ({ getValues: () => [[row[r] || '']], setValues: v => { touched.add(n); row[r] = v[0][0]; } }) }; };
  for (const k in tabs) tabs[k] = mk(k);
  const book = { getSheets: () => Object.values(tabs), getSheetByName: n => tabs[n] || null, getNumSheets: () => 2, insertSheet: n => tabs[n] = mk(n) };
  const c = vm.createContext({ SpreadsheetApp: { getActiveSpreadsheet: () => book, flush() {} }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => k === 'ARC_TOKEN' ? token : null }) }, ContentService: { createTextOutput: x => ({ setMimeType: () => JSON.parse(x) }), MimeType: {} } });
  vm.runInContext(read('apps-script.gs').replace(/\r/g, ''), c);
  const post = o => c.doPost({ postData: { contents: JSON.stringify(o) } });
  assert.equal(c.doGet({ parameter: {} }).error, 'key'); assert.equal(post({ tasks: [] }).error, 'key'); assert.equal(touched.size, 0);
  token = 'k'; assert.equal(post({ token: 'k', tasks: [{ id: 1, category: 'WORK' }], vision: {}, research: [{ title: 'r' }], meta: {} }).ok, true);
  assert.deepEqual([...touched].sort(), ['ARC_Data', 'hide ARC_Data']); assert.equal(c.doGet({ parameter: { token: 'k' } }).tasks.length, 1);
  assert.equal(c.plannerSheet().getName(), 'TASKS');
});
test('the retired link is dropped and its data set aside, not deleted', () => {
  const store = { 'arc.sheetUrl': 'https://script.google.com/macros/s/AKfycbx-cJEh9Hd8zzz/exec', 'meridian.tasks': '[{"id":1}]', 'arc.dirty': '1' };
  const c = vm.createContext({ window: { ARC_LINK: 'NEW' }, logErr() {}, localStorage: { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = v; }, removeItem: k => delete store[k] } });
  const i = core.indexOf('(function useOneLink'), run = () => vm.runInContext(core.slice(i, core.indexOf('})();', i) + 5), c); run(); run();
  assert.equal(store['arc.sheetUrl'], 'NEW'); assert.equal(store['meridian.tasks'], undefined); assert.equal(JSON.parse(store['arc.old'])['meridian.tasks'], '[{"id":1}]');
});
test('the 90-day clean-up never touches sheet tasks (that would delete their rows)', () => {
  const store = {}, c = vm.createContext({ toDateStr: () => '2026-10-01', safeJSON: (k, d) => d, unionById: (a, b) => b, logErr() {}, localStorage: { setItem: (k, v) => { store[k] = v; } } });
  vm.runInContext("var tasks=[{id:1,planner:'r1',done:true,repeat:'DAILY',due:'2026-01-01'},{id:2,done:true,repeat:'DAILY',due:'2026-01-01'}];" + fn(core, 'pruneOldCompletedRepeats') + ';pruneOldCompletedRepeats()', c);
  assert.equal(vm.runInContext('tasks.map(t=>t.id).join()', c), '1');
});
test('meeting reports count and group the right tasks', () => {
  const report = read('js/report.js'), pl = read('js/planner-sync.js'), off = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const c = vm.createContext({ todayStr: () => '2026-12-31', offsetDate: off, safeJSON: (k, d) => d, storeLocal() {}, localStorage: { getItem: () => null }, sheetKey: () => 'k', plUrl: () => 'x',
    toDateStr: d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'), pri: id => ({ weight: { URGENT: 4, HIGH: 3, MEDIUM: 2 }[id] || 1 }) });
  const T = (title, due, st, x) => ({ id: title + due, title, due, planner: title + due, priority: 'HIGH', done: st === 'C', inProgress: st === 'I', planned: st === '', completedAt: st === 'C' ? new Date(((x && x.on) || due) + 'T12:00:00').getTime() : null, level: 'Week', type: 'Task', ...x });
  c.tasks = [T('Track', '2026-12-28', 'C'), T('Track.', '2026-12-29', 'C'), T('Late one', '2026-12-20', 'C', { on: '2026-12-30' }), T('Older', '2026-12-10', 'C'), T('Scan', '2026-12-29', 'C', { qty: '4', unit: 'scans' }),
    T('Slipped', '2026-12-22', 'P'), T('Soon', '2027-01-05', 'P'), T('Idea', null, ''), T('Call', '2026-12-29', '', { type: 'Meeting' }), T('Goal', '2027-12-31', 'I', { level: 'Year' }), T('Private', '2026-12-29', 'C', { planner: undefined })];
  vm.runInContext(pl.slice(0, pl.indexOf('/* New work tasks go')) + report.slice(0, report.indexOf('/* ---- Choosing and preparing')), c);
  const r = (k, o) => vm.runInContext(`(r=>JSON.stringify({s:r.stats.map(x=>x[1]).join(),done:r.by('done').items.map(i=>i.title+i.n).sort().join(),next:r.by('next').items.map(i=>i.title).join(),pend:r.by('pend').items.map(i=>i.title+i.late).join(),u:r.units,m:r.meetings.length,goals:r.by('goals')&&r.by('goals').items.map(i=>i.title).join()}))(rpBuild('${k}',${o}))`, c);
  assert.deepEqual(JSON.parse(r('week', 0)), { s: '4,0,1,1', done: 'Late one1,Scan1,Track2', next: 'Soon', pend: 'Slippedtrue', u: [{ unit: 'scans', done: 4, left: 0 }], m: 1 });
  const w = vm.runInContext("(r=>JSON.stringify([r.groups.map(g=>g.items.map(i=>i.title+'|'+i.qty).join('+')),r.noNote,rpSummary(r)]))(rpBuild('week',0))", c);
  assert.deepEqual(JSON.parse(w), [['Track|', 'Track|+Scan|4 scans', 'Late one|'], 4, '4 tasks were completed, including Late one, Track and Scan. Still open: 1 pending and 1 planned (1 overdue). Key numbers: 4 scans.']);
  assert.equal(JSON.parse(r('month', 0)).s, '5,0,1,1'); assert.equal(JSON.parse(r('year', 0)).goals, 'Goal'); assert.equal(JSON.parse(r('week', -3)).done, 'Older1');
});
test('reports open on the period that just ended, and group routine work', () => {
  const report = read('js/report.js'), pl = read('js/planner-sync.js'), off = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  let day = '2026-12-31', store = {};
  const c = vm.createContext({ todayStr: () => day, offsetDate: off, safeJSON: (k, d) => store[k] || d, storeLocal: (k, v) => { store[k] = v; }, cloudMark() {}, localStorage: { getItem: () => null }, sheetKey: () => 'k', plUrl: () => 'x',
    toDateStr: d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'), pri: id => ({ weight: { URGENT: 4, HIGH: 3, MEDIUM: 2 }[id] || 1 }) });
  const T = (title, due, x) => ({ id: title + due, title, due, planner: title + due, priority: 'HIGH', done: true, completedAt: new Date(due + 'T12:00:00').getTime(), level: 'Week', type: 'Task', ...x });
  c.tasks = [T('Track', '2026-12-28', { priority: 'URGENT' }), T('Track', '2026-12-29', { priority: 'URGENT' }), T('Track', '2026-12-30', { priority: 'URGENT' }), T('Fix the pump', '2026-12-30', { notes: 'Runs again' }), T('Tidy', '2026-12-30', { priority: '' })];
  vm.runInContext(pl.slice(0, pl.indexOf('/* New work tasks go')) + report.slice(0, report.indexOf('/* ---- Choosing and preparing')), c);
  const start = () => JSON.parse(vm.runInContext("JSON.stringify(['week','month','year'].map(rpStart))", c));
  assert.deepEqual(start(), [0, 0, 0]);
  day = '2027-01-01'; assert.deepEqual(start(), [0, -1, -1]);           // same week, but the month and year have just ended
  day = '2027-01-04'; assert.deepEqual(start(), [-1, -1, -1]);          // Monday
  c.tasks.push(T('New', '2027-01-04')); assert.deepEqual(start(), [-1, -1, -1]);
  day = '2027-01-06'; assert.deepEqual(start(), [0, 0, -1]);
  const r = () => JSON.parse(vm.runInContext("(r=>JSON.stringify({g:r.groups.map(g=>g.label+':'+g.items.map(i=>i.title+i.n).join()),top:r.top.map(i=>i.title),miss:r.missing.length,prev:r.prev,id:r.id}))(rpBuild('week',-1))", c)), a = r();
  assert.deepEqual(a.g, ['Wednesday 30 December:Fix the pump1,Tidy1', 'Routine work:Track3']); assert.deepEqual(a.top, ['Fix the pump']); assert.equal(a.miss, 2); assert.equal(a.prev, 0);
  vm.runInContext("rpSave('" + a.id + "', { top: ['tidy'] })", c); assert.deepEqual(r().top, ['Tidy']); assert.ok(store['arc.reports'][a.id].at > 0);
});
test('Android: a change is kept even when the web view forgets it', () => {
  const file = new Map(); let full = false;
  const store = { load: () => JSON.stringify(Object.fromEntries(file)), set: (k, v) => !full && !!file.set(k, v), remove: k => (file.delete(k), true), clear: () => (file.clear(), true) };
  const start = (data, ArcStore) => {
    class Storage { getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(String(k), String(v)); } removeItem(k) { this.m.delete(k); } clear() { this.m.clear(); } key(i) { return [...this.m.keys()][i]; } get length() { return this.m.size; } }
    const L = new Storage(); L.m = new Map(Object.entries(data));
    const c = vm.createContext({ Storage, console: { error() {} } }); c.window = c; c.localStorage = L; c.ArcStore = ArcStore; c.Capacitor = { isNativePlatform: () => true };
    vm.runInContext(read('js/keep.js'), c); return L;
  };
  const disk = L => Object.fromEntries(L.m);
  let L = start({ tasks: 'old', link: 'x' }, store);                    // first start after the update: nothing lost
  assert.equal(file.get('tasks'), 'old'); const stale = disk(L);
  L.setItem('tasks', 'new'); L.removeItem('link'); L.setItem('extra', '1');
  L = start(stale, store); assert.deepEqual([L.getItem('tasks'), L.getItem('link'), L.getItem('extra')], ['new', null, '1']);
  L = start(disk(L), undefined); L.setItem('tasks', 'newer');           // a start without the file store must not lose out later
  L = start(disk(L), store); assert.equal(L.getItem('tasks'), 'newer'); assert.equal(file.get('tasks'), 'newer');
  full = true; assert.throws(() => L.setItem('tasks', 'newest')); full = false;
  L = start(disk(L), store); assert.equal(L.getItem('tasks'), 'newest'); assert.equal(file.get('tasks'), 'newest');
  L.clear(); L = start({ tasks: 'ghost' }, store); assert.equal(L.getItem('tasks'), null);
});
test('speech: uses the phone engine, never hangs, and falls back from an online voice', async () => {
  const calls = [], store = {}; let act = () => 'done', vol = 5;
  let voices = [{ name: 'en-us-x-a-local', lang: 'en-US' }, { name: 'en-in-x-b-network', lang: 'en-IN', online: true }, { name: 'en-in-x-c-local', lang: 'en-IN' }, { name: 'en-in-x-c-network', lang: 'en-IN', online: true }, { name: 'en-IN-language', lang: 'en-IN' }];
  const c = vm.createContext({ setTimeout: (f, ms) => setTimeout(f, ms / 1000), clearTimeout, prefs: { rate: 0.95, voiceName: 'Microsoft Neerja' }, logErr(e) { throw e; }, Intl, addEventListener() {},
    localStorage: { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = v; } } });
  c.window = c;
  c.ArcSpeech = { voices: () => JSON.stringify(voices), volume: () => vol, stop() {}, speak(id, text, voice) { calls.push(voice); const r = act(voice); if (r) setTimeout(() => { c.arcSpeechEvent(id, 'start'); c.arcSpeechEvent(id, r); }, 1); } };
  vm.runInContext(read('js/speech.js') + ';this.S=Speech', c); const S = c.S;
  assert.equal(await S.speak('hello'), 'done'); assert.equal(calls.pop(), 'en-in-x-c-local');      // a laptop voice name does not break the phone
  assert.deepEqual([...S.options()].map(o => o.label), ['India · Voice 1 (needs internet)', 'India · Voice 2', 'United States · Voice 1']);
  S.choose('en-in-x-b-network'); act = v => /network/.test(v) ? 'error' : 'done'; calls.length = 0;
  assert.equal(await S.speak('hello'), 'done'); assert.deepEqual(calls, ['en-in-x-b-network', 'en-in-x-c-local']);
  act = () => null; assert.equal(await S.speak('no answer'), 'failed');                            // engine silent: gives up by itself
  const p = S.speak('long'); S.stop(); assert.equal(await p, 'stopped');
  voices = []; act = () => 'error'; assert.equal(await S.speak('x'), 'failed'); vol = 0; assert.equal(S.muted(), true);
});
test('dictation goes on through pauses until Done, and keeps every word', async () => {
  const sent = [], ends = [];
  const mk = () => { const c = vm.createContext({ setTimeout: (f, ms) => setTimeout(f, ms / 100), clearTimeout, logErr(e) { throw e; }, navigator: { userAgent: 'x' }, Speech: { awake() {} },
      Capacitor: { Plugins: { SpeechRecognition: { checkPermissions: async () => ({ speechRecognition: 'granted' }) } } },
      ArcListen: { start(id) { c.id = id; }, stop() { sent.push('stop'); }, cancel() { sent.push('cancel'); } } });
    c.window = c; vm.runInContext(read('js/listen.js') + ';this.D=Dictate', c); return c; };
  const c = mk(); let text = ''; const ev = (w, d) => c.arcListenEvent(c.id, w, d || '');
  const go = async o => { c.D.start(Object.assign({ onText: t => { text = t; }, onEnd: e => ends.push(e) }, o)); await new Promise(r => setTimeout(r, 5)); };
  await go({}); ev('ready'); ev('partial', 'call the'); ev('partial', 'call the supplier'); ev('final', 'Call the supplier'); ev('again');
  ev('again'); ev('again');                                              // long silence: still listening
  assert.equal(c.D.active(), true);
  ev('partial', 'tomorrow at 4'); ev('again');                           // the recogniser failed in mid-sentence: words are kept
  assert.equal(text, 'Call the supplier tomorrow at 4');
  ev('final', 'buy groceries today'); ev('again'); assert.equal(text, 'Call the supplier tomorrow at 4. Buy groceries today');
  ev('partial', 'send the'); const p = c.D.stop(); ev('final', 'send the report to'); ev('again'); ev('finished');
  assert.equal(await p, 'Call the supplier tomorrow at 4. Buy groceries today. Send the report to'); assert.equal(c.D.active(), false);
  await go({}); ev('final', 'call Ravi tomorrow at 4:00 p.m.'); ev('again'); ev('final', 'send the report on Monday'); assert.equal(text, 'call Ravi tomorrow at 4:00 pm. Send the report on Monday'); await c.D.stop();
  await go({ text: 'Send the report to' }); ev('final', 'call centre'); assert.equal(text, 'Send the report to call centre');
  ev('partial', 'call centre number two'); assert.equal(text, 'Send the report to call centre number two');       // repeated words are not doubled
  const q = c.D.stop(); assert.equal(await q, 'Send the report to call centre number two');                        // no answer from the phone: gives up waiting
  await go({}); ev('partial', 'one long sentence about work'); ev('partial', 'then more'); assert.equal(text, 'one long sentence about work then more');
  ev('error', 'network'); assert.deepEqual(ends, ['network']); assert.equal(text, 'one long sentence about work then more');
});
test('spoken sentences become tasks, and only clear commands are commands', () => {
  const v = read('js/voice.js'), c = vm.createContext({});
  vm.runInContext(fn(read('js/core.js') + '\n' + read('js/screens.js') + '\n' + read('js/shell.js') + '\nfunction toDateStr(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");\n}\n', 'toDateStr') +
    ';function offsetDate(x,n){const d=new Date(x+"T00:00");d.setDate(d.getDate()+n);return toDateStr(d)};' + v.slice(0, v.indexOf('/* Optional smarter')) + v.slice(v.indexOf('/* ---- command routing'), v.indexOf('/* ---- Google Tasks')) + ';this.P=parseMany;this.C=parseCommand', c);
  const now = new Date(2027, 0, 2), P = t => JSON.stringify(c.P(t, now).map(i => [i.title, i.due.slice(5), i.fixedTime || i.reminder || '', i.alarm ? 1 : 0]));
  for (const t of ['Send the report by end of the day', 'Check the enclosure drawings', 'Read the contract today', 'Show the samples to the client tomorrow', 'Finish the report by Friday', 'Mark the boxes']) assert.equal(c.C(t).intent, 'add', t);
  for (const [t, i] of [['Mark the supplier call done', 'complete'], ['I finished the report', 'complete'], ['tick off gym', 'complete'], ['Push everything to tomorrow', 'moveAll'], ['What is left today?', 'query'], ["What's next", 'query'], ['Start my evening brief', 'brief'], ['morning brief', 'brief'], ['cancel', 'cancel']]) assert.equal(c.C(t).intent, i, t);
  assert.equal(P('Call the supplier tomorrow at 4 p.m. with an alarm. Buy groceries today'), '[["Call the supplier","01-03","16:00",1],["Buy groceries","01-02","",0]]');
  assert.equal(P('Call Ravi. Tomorrow at 5. Next task order the glass by Friday remind me to pay rent on Monday'), '[["Call Ravi","01-03","17:00",0],["Order the glass","01-08","",0],["Pay rent","01-04","",0]]');
});
test('update.json matches the files that installed apps will download', () => {
  const u = JSON.parse(read('update.json')), sha = b => require('crypto').createHash('sha256').update(b).digest('hex');
  assert.match(read('index.html'), new RegExp('v=' + u.v));
  for (const [f, h] of Object.entries(u.files)) assert.equal(sha(/\.(png|woff2|ttf)$/.test(f) ? fs.readFileSync(path.join(web, f)) : Buffer.from(read(f).replace(/\r\n/g, '\n'))), h, f);
  for (const m of read('index.html').matchAll(/(?:src|href)="([\w/-]+\.\w+)/g)) assert(m[1] in u.files, m[1]);
  assert(u.native <= Number(fs.readFileSync(path.join(root, 'arc-android/android/app/build.gradle'), 'utf8').match(/versionCode (\d+)/)[1]));
});
test('version stamp is current', () => { require('child_process').execFileSync(process.execPath, [path.join(root, 'tools/release.js'), '--check']); });
