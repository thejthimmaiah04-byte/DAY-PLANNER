// ARC Day Planner — Google Apps Script backend
// Deploy as: Web app | Execute as: Me | Access: Anyone
//
// After pasting this version:
//   Deploy → Manage deployments → Edit → New version → Deploy
//
// Sheet layout:
//   ARC_Data        — raw JSON for app reads (A1=tasks, A2=vision, A3=research, A4=meta)
//   Tasks           — all tasks, human-readable table
//   Work            — Work category tasks
//   Personal        — Personal category tasks
//   2-Year Vision   — vision statement + milestones
//   Skill Building  — skill/learning tasks
//   Research: [name] — one sheet per research project (auto-created)

const DATA_SHEET = 'ARC_Data';
const ORANGE     = '#FF5500';
const DARK_HDR   = '#1A1A1A';
const WHITE      = '#FFFFFF';
const DONE_CLR   = '#888888';

/* ── Helpers ─────────────────────────────────────────────────────────────── */

/* Safety lock: ARC's readable tabs include one named "Tasks", which is cleared and rewritten.
   Inside the PLANNER sheet those tabs are never drawn, so nothing of yours can be overwritten. */
function inPlanner() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  return !!book && book.getSheets().some(s => s.getName() === 'TASKS');
}
function ss() {
  if (inPlanner()) throw new Error('ARC does not draw its own tabs in the PLANNER sheet. Nothing was changed.');
  return SpreadsheetApp.getActiveSpreadsheet();
}
/* ARC's own data. In the PLANNER sheet this one hidden tab is all that ARC ever adds. */
function dataSheet() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let s = book.getSheetByName(DATA_SHEET);
  if (!s) { s = book.insertSheet(DATA_SHEET, book.getNumSheets()); if (inPlanner()) s.hideSheet(); }
  return s;
}

function getOrCreate(name) {
  return ss().getSheetByName(name) || ss().insertSheet(name);
}

/* One Google Sheets cell holds 50,000 characters at most, so long data continues in B, C, D…
   Continuation cells start with "~" so Sheets never mistakes them for a number or formula. */
const CELL_MAX = 45000;
function readRaw(sheet, row) {
  return sheet.getRange(row, 1, 1, sheet.getMaxColumns()).getValues()[0]
    .map((v, i) => i ? String(v).replace(/^~/, '') : String(v)).join('');
}
function readCell(sheet, row) {
  const raw = readRaw(sheet, row);
  if (!raw) return null;
  return JSON.parse(raw);        // unreadable data must raise an error, never look like an empty backup
}
/* Returns false when nothing changed */
function writeCell(sheet, row, value) {
  const s = JSON.stringify(value);
  if (s === readRaw(sheet, row)) return false;
  const parts = [s.slice(0, CELL_MAX)];
  for (let i = CELL_MAX; i < s.length; i += CELL_MAX) parts.push('~' + s.slice(i, i + CELL_MAX));
  const have = sheet.getMaxColumns();
  if (parts.length > have) sheet.insertColumnsAfter(have, parts.length - have);
  while (parts.length < Math.max(have, 1)) parts.push('');
  sheet.getRange(row, 1, 1, parts.length).setValues([parts]);
  return true;
}

function safeSheetName(name) {
  // Google Sheets sheet names: max 100 chars, no [ ] * ? : / \
  return String(name).replace(/[\[\]\*\?:\/\\]/g, '-').trim().substring(0, 100);
}

function hdr(range, labels, bg) {
  range.setValues([labels]);
  range.setBackground(bg || ORANGE);
  range.setFontColor(WHITE);
  range.setFontWeight('bold');
  range.setFontSize(10);
}

function clearAndFreeze(sheet, freezeRow) {
  sheet.clearContents();
  sheet.clearFormats();
  try { if (freezeRow) sheet.setFrozenRows(freezeRow); } catch(e) {}
}

/* ── API entry points ────────────────────────────────────────────────────── */

/* ── Private key ─────────────────────────────────────────────────────────────
   Set Script property ARC_TOKEN (Project Settings → Script properties). From then on every
   request must carry the same key or it is refused, so the public link alone is useless.
   If ARC_TOKEN is not set yet, the script stays open (so an old setup keeps working). */
function keyOk(supplied) {
  var want = PropertiesService.getScriptProperties().getProperty('ARC_TOKEN');
  if (!want) return !inPlanner();                 // the PLANNER sheet is never open without a key
  return String(supplied || '') === want;
}

function doGet(e) {
  if (!keyOk(e && e.parameter && e.parameter.token)) return json({ error: 'key', tasks: [], vision: {}, research: [], meta: {} });
  if (e && e.parameter) {
    if (e.parameter.action === 'calendar')       return getCalendarEvents(e);
    if (e.parameter.action === 'requestAccess')  return requestCalendarAccess(e);
    if (e.parameter.action === 'feed')           return proxyFeed(e);
    if (e.parameter.action === 'speak')          return cloudSpeak(e);
    if (e.parameter.action === 'nlu')            return cloudNLU(e);
    if (/^gt/.test(e.parameter.action))          return googleTasks(e);
  }
  const s = dataSheet();
  return json({
    v: 2,
    tasks:    readCell(s, 1) || [],
    vision:   readCell(s, 2) || {},
    research: readCell(s, 3) || [],
    meta:     readCell(s, 4) || {}
  });
}

function doPost(e) {
  const d = JSON.parse(e.postData.contents);
  if (!keyOk(d.token)) return json({ ok: false, error: 'key' });
  if (d.action === 'planner') return plannerSync(d);
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const s = dataSheet(), draw = !inPlanner();
    // Raw JSON for the app; the readable tabs are redrawn only when their data really changed
    if (d.tasks    !== undefined && writeCell(s, 1, d.tasks)    && draw) writeTaskSheets(d.tasks);
    if (d.vision   !== undefined && writeCell(s, 2, d.vision)   && draw) writeVisionSheet(d.vision);
    if (d.research !== undefined && writeCell(s, 3, d.research) && draw) writeResearchSheets(d.research);
    if (d.meta     !== undefined) writeCell(s, 4, d.meta);
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }

  return json({ ok: true, syncedAt: new Date().toISOString() });
}

/* ── Task sheets ─────────────────────────────────────────────────────────── */

function writeTaskSheets(tasks) {
  const COLS = ['Title', 'Priority', 'Due Date', 'Status', 'Time', 'Duration (min)', 'Repeat', 'Notes'];

  const groups = {
    'Tasks':         tasks,
    'Work':          tasks.filter(t => t.category === 'WORK'),
    'Personal':      tasks.filter(t => t.category === 'PERSONAL'),
    'Skill Building':tasks.filter(t => t.category === 'SKILLS' || t.category === 'SKILL'),
  };

  Object.keys(groups).forEach(name => {
    const list = groups[name];
    const sheet = getOrCreate(name);
    clearAndFreeze(sheet, 1);

    hdr(sheet.getRange(1, 1, 1, COLS.length), COLS);

    if (!list.length) {
      sheet.getRange(2, 1).setValue('No tasks in this category yet.');
      sheet.getRange(2, 1).setFontColor(DONE_CLR).setFontStyle('italic');
    } else {
      const pending = list.filter(t => !t.done);
      const done    = list.filter(t =>  t.done);
      const ordered = [...pending, ...done];

      const rows = ordered.map(t => [
        t.title    || '',
        t.priority || '',
        t.due      || '',
        t.done ? 'Done' : t.inProgress ? 'In Progress' : 'Pending',
        t.fixedTime || t.time || '',
        t.estimate  || t.duration || '',
        t.repeat    || '',
        t.notes     || ''
      ]);
      sheet.getRange(2, 1, rows.length, COLS.length).setValues(rows);

      // Grey out done rows
      ordered.forEach((t, i) => {
        if (t.done) {
          sheet.getRange(i + 2, 1, 1, COLS.length)
               .setFontColor(DONE_CLR)
               .setFontStyle('italic');
        }
      });

      // Priority colour in column B
      ordered.forEach((t, i) => {
        const cell = sheet.getRange(i + 2, 2);
        if      (t.priority === 'HIGH')   cell.setBackground('#FF5500').setFontColor(WHITE);
        else if (t.priority === 'MEDIUM') cell.setBackground('#F5A623').setFontColor(WHITE);
        else if (t.priority === 'LOW')    cell.setBackground('#444444').setFontColor(WHITE);
      });
    }

    try { sheet.autoResizeColumns(1, COLS.length); } catch(e) {}
  });
}

/* ── Vision sheet ────────────────────────────────────────────────────────── */

function writeVisionSheet(vision) {
  const sheet = getOrCreate('2-Year Vision');
  clearAndFreeze(sheet, 1);

  // Title banner
  const banner = sheet.getRange('A1:D1');
  banner.merge();
  banner.setValue('2-YEAR VISION');
  banner.setBackground(ORANGE).setFontColor(WHITE).setFontWeight('bold').setFontSize(13);

  sheet.getRange('A2').setValue('Vision Statement').setFontWeight('bold');
  sheet.getRange('B2:D2').merge().setValue(vision.statement || '—');

  sheet.getRange('A3').setValue('Target Date').setFontWeight('bold');
  sheet.getRange('B3').setValue(vision.target || '—');

  // Milestones header
  const milestones = Array.isArray(vision.milestones) ? vision.milestones : [];
  hdr(sheet.getRange('A5:E5'), ['Milestone', 'Target Month', 'Tasks Done', 'Progress %', 'Status'], DARK_HDR);

  if (milestones.length) {
    const rows = milestones.map(ms => {
      const msTasks   = Array.isArray(ms.tasks) ? ms.tasks : [];
      const total     = msTasks.length;
      const done      = msTasks.filter(t => t.done).length;
      const pct       = total ? Math.round(done / total * 100) : 0;
      const status    = pct === 100 ? '✓ Complete' : pct > 50 ? 'In Progress' : total ? 'Starting' : 'No tasks yet';
      return [ms.title || '', ms.target || '', `${done} / ${total}`, pct + '%', status];
    });
    sheet.getRange(6, 1, rows.length, 5).setValues(rows);

    // Colour status column
    milestones.forEach((ms, i) => {
      const msT  = Array.isArray(ms.tasks) ? ms.tasks : [];
      const pct  = msT.length ? Math.round(msT.filter(t=>t.done).length / msT.length * 100) : 0;
      const cell = sheet.getRange(i + 6, 5);
      if      (pct === 100) cell.setBackground('#1A7340').setFontColor(WHITE);
      else if (pct  >  50)  cell.setBackground('#F5A623').setFontColor(WHITE);
      else if (msT.length)  cell.setBackground('#C0392B').setFontColor(WHITE);
    });
  } else {
    sheet.getRange('A6').setValue('No milestones added yet.').setFontColor(DONE_CLR).setFontStyle('italic');
  }

  try { sheet.autoResizeColumns(1, 5); } catch(e) {}
}

/* ── Research sheets ─────────────────────────────────────────────────────── */

function writeResearchSheets(research) {
  if (!Array.isArray(research)) return;

  research.forEach(proj => {
    const sheetName = safeSheetName('Research: ' + (proj.title || 'Untitled'));
    const sheet     = getOrCreate(sheetName);
    clearAndFreeze(sheet, 0);

    let row = 1;

    // Project title banner
    const titleCell = sheet.getRange(row, 1, 1, 3);
    titleCell.merge();
    titleCell.setValue(proj.title || 'Untitled Project');
    titleCell.setBackground(ORANGE).setFontColor(WHITE).setFontWeight('bold').setFontSize(13);
    row += 2;

    // ── Tasks ──────────────────────────────────────────────────────────
    hdr(sheet.getRange(row, 1, 1, 2), ['TASKS', 'STATUS'], DARK_HDR);
    row++;

    const tasks = Array.isArray(proj.tasks) ? proj.tasks : [];
    if (tasks.length) {
      const tRows = tasks.map(t => [t.title || '', t.done ? '✓ Done' : '○ Pending']);
      sheet.getRange(row, 1, tRows.length, 2).setValues(tRows);
      tasks.forEach((t, i) => {
        const r = sheet.getRange(row + i, 1, 1, 2);
        if (t.done) { r.setFontColor(DONE_CLR).setFontStyle('italic'); }
        sheet.getRange(row + i, 2).setHorizontalAlignment('center');
      });
      row += tRows.length;
    } else {
      sheet.getRange(row, 1).setValue('No tasks yet').setFontColor(DONE_CLR).setFontStyle('italic');
      row++;
    }

    row++; // blank spacer

    // ── Targets ────────────────────────────────────────────────────────
    hdr(sheet.getRange(row, 1, 1, 3), ['TARGETS', 'STATUS', 'TARGET DATE'], DARK_HDR);
    row++;

    const targets = Array.isArray(proj.targets) ? proj.targets : [];
    if (targets.length) {
      const tgRows = targets.map(t => [t.title || '', t.done ? '✓ Done' : '○ Pending', t.targetDate || '']);
      sheet.getRange(row, 1, tgRows.length, 3).setValues(tgRows);
      targets.forEach((t, i) => {
        if (t.done) sheet.getRange(row + i, 1, 1, 3).setFontColor(DONE_CLR).setFontStyle('italic');
        sheet.getRange(row + i, 2).setHorizontalAlignment('center');
        if (t.targetDate) sheet.getRange(row + i, 3).setFontColor(ORANGE).setFontWeight('bold');
      });
      row += tgRows.length;
    } else {
      sheet.getRange(row, 1).setValue('No targets yet').setFontColor(DONE_CLR).setFontStyle('italic');
      row++;
    }

    row++;

    // ── Notes ──────────────────────────────────────────────────────────
    hdr(sheet.getRange(row, 1, 1, 3), ['NOTES', '', ''], DARK_HDR);
    row++;
    const notesCell = sheet.getRange(row, 1, 1, 3);
    notesCell.merge();
    notesCell.setValue(proj.notes || '');
    notesCell.setWrap(true);
    row += 3;

    // Progress summary in top-right
    const total = tasks.length, done = tasks.filter(t=>t.done).length;
    const pct   = total ? Math.round(done / total * 100) : 0;
    const summaryCell = sheet.getRange(1, 5, 1, 2);
    summaryCell.merge();
    summaryCell.setValue(`Tasks: ${done}/${total}  (${pct}%)`);
    summaryCell.setBackground(pct === 100 ? '#1A7340' : pct > 0 ? '#F5A623' : DARK_HDR);
    summaryCell.setFontColor(WHITE).setFontWeight('bold').setHorizontalAlignment('center');

    try { sheet.setColumnWidth(1, 260); sheet.setColumnWidth(2, 110); sheet.setColumnWidth(3, 110); } catch(e) {}
  });
}

/* ── Google Calendar ─────────────────────────────────────────────────────── */

function getCalendarEvents(e) {
  const email = (e.parameter.email || '').trim();
  const days  = Math.min(parseInt(e.parameter.days || '14'), 60);
  try {
    const cal = email ? CalendarApp.getCalendarById(email) : CalendarApp.getDefaultCalendar();
    if (!cal) return json({ error: 'Calendar not found. Check that the email is correct and the calendar is shared.' });
    const now = new Date();
    const end = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    const result = cal.getEvents(now, end).map(ev => ({
      id: ev.getId(), title: ev.getTitle(), description: ev.getDescription() || '',
      start: ev.getStartTime().toISOString(), end: ev.getEndTime().toISOString(),
      allDay: ev.isAllDayEvent(), location: ev.getLocation() || ''
    }));
    return json({ events: result });
  } catch(err) { return json({ error: err.toString() }); }
}

/* ── News feed proxy ─────────────────────────────────────────────────────────
   Browsers cannot read most news RSS feeds directly (CORS), and free public
   proxies have started requiring API keys. This fetches a feed server-side.
   Only the hosts below are allowed, so it cannot be used as an open proxy. */
var FEED_HOSTS = ['news.google.com', 'feeds.bbci.co.uk', 'www.thehindu.com', 'indianexpress.com'];
function proxyFeed(e) {
  try {
    var url = String(e.parameter.url || '');
    var m = url.match(/^https:\/\/([^\/?#]+)\//);
    if (!m || FEED_HOSTS.indexOf(m[1]) < 0) return json({ ok: false, error: 'host not allowed' });
    var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true,
                                     headers: { 'User-Agent': 'Mozilla/5.0' } });
    return json({ ok: r.getResponseCode() === 200, text: r.getContentText().slice(0, 400000) });
  } catch (err) { return json({ ok: false, error: String(err) }); }
}

/* ── Google Tasks ────────────────────────────────────────────────────────────
   One-time setup:
   1. Left sidebar → Services (+) → add "Google Tasks API".
   2. Project Settings → Script properties → add ARC_TOKEN = any long random phrase.
   3. Deploy → Manage deployments → New version (approve the new permission).
   The app sends the same phrase with each request; without it nothing happens. */
function googleTasks(e) {
  try {
    var want = PropertiesService.getScriptProperties().getProperty('ARC_TOKEN');
    if (!want) return json({ ok: false, error: 'No key set yet. Add ARC_TOKEN under Script properties.' });
    if (String(e.parameter.token || '') !== want) return json({ ok: false, error: 'Wrong key. It must match ARC_TOKEN exactly.' });
    var a = e.parameter.action, list = '@default';
    if (a === 'gtPing') { Tasks.Tasklists.get(list); return json({ ok: true }); }
    if (a === 'gtAdd') {
      var body = { title: String(e.parameter.title || '').slice(0, 1000), notes: String(e.parameter.notes || '').slice(0, 8000) };
      if (/^\d{4}-\d{2}-\d{2}$/.test(e.parameter.due || '')) body.due = e.parameter.due + 'T00:00:00.000Z';
      var t = Tasks.Tasks.insert(body, list);
      return json({ ok: true, id: t.id });
    }
    if (a === 'gtDue' && e.parameter.id && /^\d{4}-\d{2}-\d{2}$/.test(e.parameter.due || '')) {
      Tasks.Tasks.patch({ due: e.parameter.due + 'T00:00:00.000Z' }, list, e.parameter.id);
      return json({ ok: true });
    }
    if (a === 'gtDone' && e.parameter.id) {
      Tasks.Tasks.patch({ status: 'completed' }, list, e.parameter.id);
      return json({ ok: true });
    }
    return json({ ok: false, error: 'unknown action' });
  } catch (err) { return json({ ok: false, error: String(err) }); }
}

/* ── Optional paid extras (off until you add the keys) ───────────────────────
   Both need ARC_TOKEN to be set, so nobody else can spend your credit.
   Natural voice: Script properties AZURE_KEY and AZURE_REGION (e.g. centralindia).
   Smarter understanding: Script property ANTHROPIC_KEY. */
function requireSecret(e) {
  var want = PropertiesService.getScriptProperties().getProperty('ARC_TOKEN');
  return !!want && String(e.parameter.token || '') === want;
}
function cloudSpeak(e) {
  try {
    if (!requireSecret(e)) return json({ ok: false, error: 'key' });
    var p = PropertiesService.getScriptProperties(), key = p.getProperty('AZURE_KEY'), region = p.getProperty('AZURE_REGION') || 'centralindia';
    if (!key) return json({ ok: false, error: 'AZURE_KEY not set' });
    var text = String(e.parameter.text || '').slice(0, 700).replace(/[<>&]/g, ' ');
    var voice = String(e.parameter.voice || 'en-IN-NeerjaNeural').replace(/[^A-Za-z0-9-]/g, '');
    var ssml = '<speak version="1.0" xml:lang="en-IN"><voice name="' + voice + '">' + text + '</voice></speak>';
    var r = UrlFetchApp.fetch('https://' + region + '.tts.speech.microsoft.com/cognitiveservices/v1', {
      method: 'post', contentType: 'application/ssml+xml', payload: ssml, muteHttpExceptions: true,
      headers: { 'Ocp-Apim-Subscription-Key': key, 'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3', 'User-Agent': 'ARC' } });
    if (r.getResponseCode() !== 200) return json({ ok: false, error: 'tts ' + r.getResponseCode() });
    return json({ ok: true, audio: Utilities.base64Encode(r.getContent()) });
  } catch (err) { return json({ ok: false, error: String(err) }); }
}
function cloudNLU(e) {
  try {
    if (!requireSecret(e)) return json({ ok: false, error: 'key' });
    var key = PropertiesService.getScriptProperties().getProperty('ANTHROPIC_KEY');
    if (!key) return json({ ok: false, error: 'ANTHROPIC_KEY not set' });
    var today = String(e.parameter.today || ''), dow = String(e.parameter.dow || '');
    var sys = 'You turn a spoken request into task objects for a day planner. Today is ' + dow + ' ' + today + ' (YYYY-MM-DD). ' +
      'Reply with ONLY a JSON array. Each item: {"title": short imperative text, "due": "YYYY-MM-DD", "fixedTime": "HH:MM" or null (an appointment at that time), ' +
      '"reminder": "HH:MM" or null (when to remind), "alarm": true if they asked for an alarm, "priority": "URGENT"|"HIGH"|"MEDIUM"|"LOW", ' +
      '"category": "WORK"|"PERSONAL"|"SKILL"|"VISION", "estimate": minutes or null}. Default due is today and priority MEDIUM. Never invent tasks.';
    var r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      payload: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 700, system: sys,
                                messages: [{ role: 'user', content: String(e.parameter.text || '').slice(0, 800) }] }) });
    if (r.getResponseCode() !== 200) return json({ ok: false, error: 'claude ' + r.getResponseCode() });
    var txt = JSON.parse(r.getContentText()).content[0].text;
    var m = txt.match(/\[[\s\S]*\]/);
    return json({ ok: true, items: m ? JSON.parse(m[0]) : [] });
  } catch (err) { return json({ ok: false, error: String(err) }); }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ── Calendar access request ─────────────────────────────────────────────── */

function requestCalendarAccess(e) {
  const calEmail   = (e.parameter.email || '').trim();
  if (!calEmail) return json({ error: 'No email provided.' });

  const scriptEmail = Session.getEffectiveUser().getEmail();
  const subject     = 'ARC Day Planner — Calendar access request';
  const body =
    'Hello,\n\n' +
    'Your ARC Day Planner app is trying to sync events from the Google Calendar\n' +
    'associated with this email address (' + calEmail + ').\n\n' +
    'To grant access, please follow these steps:\n\n' +
    '  1. Open Google Calendar → calendar.google.com\n' +
    '  2. On the left sidebar, hover over your calendar and click the three-dot menu → Settings and sharing\n' +
    '  3. Scroll to "Share with specific people or groups" and click "+ Add people"\n' +
    '  4. Enter this address: ' + scriptEmail + '\n' +
    '  5. Set permission to "See all event details"\n' +
    '  6. Click Send\n\n' +
    'Once you accept, your ARC app will be able to sync events automatically.\n\n' +
    '— ARC Day Planner';

  try {
    MailApp.sendEmail(calEmail, subject, body);
    return json({ ok: true, scriptEmail: scriptEmail });
  } catch(err) {
    return json({ error: err.toString() });
  }
}

/* ── One-time authorization helper ───────────────────────────────────────────
   SELECT "authorizeAll" in the function dropdown, then click ▶ Run.
   Click "Review Permissions" → Allow → then re-deploy as a new version.
   This grants both Calendar AND Mail permissions in one step.
   ────────────────────────────────────────────────────────────────────────── */
function authorizeAll() {
  const cal = CalendarApp.getDefaultCalendar();
  Logger.log('✓ Calendar: ' + cal.getName());
  MailApp.getRemainingDailyQuota(); // touch MailApp to trigger permission
  Logger.log('✓ Mail: permission granted. Daily quota: ' + MailApp.getRemainingDailyQuota());
  if (PropertiesService.getScriptProperties().getProperty('PLANNER_ID')) Logger.log('✓ PLANNER sheet: ' + plannerSheet().getParent().getName());
  Logger.log('Now re-deploy as a new version.');
}

function authorizeCalendar() { authorizeAll(); }

/* ── PLANNER sheet (two-way task sync) ───────────────────────────────────────
   Script properties needed:
     ARC_TOKEN   = your private phrase (required: this never runs without it)
     PLANNER_ID  = the link of your PLANNER spreadsheet (not needed when this script lives inside it)
     PLANNER_TAB = optional, defaults to TASKS
   Columns are found by their header, so you can reorder them. Each task row gets an ID in an
   "ARC ID" column, so the right row is changed even after sorting. DAY is a formula: never written. */
var PL_COLS = { title: 'Task', status: 'Status', due: 'Deadline', time: 'Time', priority: 'Attention', repeat: 'Repeat', notes: 'Remarks / Discussion',
                level: 'Level', type: 'Type', urgent: 'Urgent', important: 'Important', repeatDay: 'Repeat day', qty: 'Qty', unit: 'Unit', source: 'Source' };
var PL_PRI  = { URGENT: 'CRITICAL', HIGH: 'IMPORTANT', MEDIUM: 'ADVICED', LOW: '' };

function plannerSheet() {
  var p = PropertiesService.getScriptProperties(), raw = String(p.getProperty('PLANNER_ID') || '').trim();
  if (!raw && inPlanner()) return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(p.getProperty('PLANNER_TAB') || 'TASKS');
  if (!raw) throw new Error('PLANNER_ID is not set. Add it under Script properties.');
  var m = raw.match(/\/d\/([A-Za-z0-9_-]+)/), tab = p.getProperty('PLANNER_TAB') || 'TASKS';
  var sh = SpreadsheetApp.openById(m ? m[1] : raw).getSheetByName(tab);
  if (!sh) throw new Error('There is no tab called ' + tab + ' in that sheet.');
  return sh;
}

function plannerSync(d) {
  if (!requireSecret({ parameter: { token: d.token } }))
    return json({ ok: false, planner: true, error: 'Add ARC_TOKEN under Script properties first, and use the same phrase in the app.' });
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = plannerSheet(), col = plannerCols(sh), failed = [];
    var rows = plannerRead(sh, col);
    (d.ops || []).forEach(function (o) {
      try {
        var hit = rows.filter(function (r) { return r.id === o.id; })[0];
        if (o.op === 'add') {
          if (hit) return;                                   // a repeated request must not add twice
          var row = rows.reduce(function (m, r) { return Math.max(m, r.row); }, 1) + 1;
          if (row > sh.getMaxRows()) sh.insertRowAfter(sh.getMaxRows());
          plannerWrite(sh, col, row, o.f);
          var urgent = o.f.priority === 'URGENT' || o.f.priority === 'HIGH';
          var fill = { level: 'Week', type: 'Task', urgent: urgent ? 'Yes' : 'No', important: o.f.priority === 'LOW' ? 'No' : 'Yes', source: 'Manual' }, left = {};
          Object.keys(fill).forEach(function (k) { if (o.f[k] === undefined) left[k] = fill[k]; });
          if (o.f.source === undefined || o.f.source === '') left.source = o.f.source === '' ? '' : 'Manual';   // empty rows below may hold a leftover Source
          plannerWrite(sh, col, row, left);
          sh.getRange(row, col['ARC ID']).setValue("'" + o.id);
          rows.push({ id: o.id, row: row, title: o.f.title });
        } else if (o.op === 'set') {
          if (hit) plannerWrite(sh, col, hit.row, o.f);      // row gone: the sheet wins
        } else if (o.op === 'del' && hit) {
          if (hit.title !== o.title) throw new Error('"' + hit.title + '" was changed in the sheet, so it was not deleted.');
          sh.deleteRow(hit.row);
          rows = rows.filter(function (r) { return r !== hit; });
          rows.forEach(function (r) { if (r.row > hit.row) r.row--; });
        }
      } catch (err) { failed.push({ id: o.id, error: String(err.message || err) }); }
    });
    SpreadsheetApp.flush();
    return json({ ok: true, planner: true, v: 2, failed: failed, rows: plannerRead(sh, col) });
  } catch (err) {
    return json({ ok: false, planner: true, error: String(err.message || err) });
  } finally { try { lock.releaseLock(); } catch (e) {} }
}

function plannerCols(sh) {
  var head = sh.getRange(1, 1, 1, sh.getMaxColumns()).getDisplayValues()[0], col = {}, last = 0;
  head.forEach(function (h, i) { h = String(h).trim(); if (h) { last = i + 1; if (!col[h]) col[h] = i + 1; if (/^Unit\b/.test(h) && !col.Unit) col.Unit = i + 1; } });
  ['Task', 'Status', 'Deadline', 'Time'].forEach(function (h) { if (!col[h]) throw new Error('The TASKS tab has no "' + h + '" column.'); });
  if (!col['ARC ID']) {
    if (last === sh.getMaxColumns()) sh.insertColumnAfter(last);
    sh.getRange(1, last + 1).setValue('ARC ID');
    col['ARC ID'] = last + 1;
  }
  return col;
}

function plannerRead(sh, col) {
  var n = sh.getLastRow() - 1; if (n < 1) return [];
  var w = sh.getLastColumn(), rng = sh.getRange(2, 1, n, w), show = rng.getDisplayValues(), raw = rng.getValues();
  var tz = sh.getParent().getSpreadsheetTimeZone(), seen = {}, out = [];
  var back = { CRITICAL: 'URGENT', IMPORTANT: 'HIGH', ADVICED: 'MEDIUM', ADVISED: 'MEDIUM' };
  for (var i = 0; i < n; i++) {
    var get = function (h) { return col[h] ? String(show[i][col[h] - 1]).trim() : ''; };
    var title = get('Task'), id = get('ARC ID');
    if (!title) continue;
    if (!id || seen[id]) {                                   // new row, or a row copied together with its ID
      id = Utilities.getUuid().slice(0, 13);
      sh.getRange(i + 2, col['ARC ID']).setValue("'" + id);
    }
    seen[id] = 1;
    var dv = raw[i][col.Deadline - 1], tm = get('Time').match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?$/i), time = '';
    if (tm) { var hh = +tm[1]; if (tm[3]) hh = hh % 12 + (/p/i.test(tm[3]) ? 12 : 0); time = ('0' + hh).slice(-2) + ':' + tm[2]; }
    out.push({ id: id, row: i + 2, title: title, level: get('Level'), type: get('Type'), status: get('Status'),
      due: Object.prototype.toString.call(dv) === '[object Date]' ? Utilities.formatDate(dv, tz, 'yyyy-MM-dd') : '',
      time: time, priority: back[get('Attention').toUpperCase()] || 'LOW',
      repeat: get('Repeat').toUpperCase(), notes: get('Remarks / Discussion'),
      urgent: get('Urgent'), important: get('Important'), repeatDay: get('Repeat day').toUpperCase(),
      qty: col.Qty ? String(raw[i][col.Qty - 1]).trim() : '', unit: get('Unit'), source: get('Source') });
  }
  return out;
}

/* Text that Sheets might read as a formula, number, date or time is stored as plain text */
function plannerPut(sh, row, c, v) {
  if (!c) return;
  sh.getRange(row, c).setValue(typeof v === 'string' && /^[^A-Za-z]/.test(v) ? "'" + v : v);
}
function plannerWrite(sh, col, row, f) {
  Object.keys(PL_COLS).forEach(function (k) {
    if (!(k in f)) return;
    var c = col[PL_COLS[k]], v = String(f[k] || '');
    if (!c) return;
    if (k === 'qty') { sh.getRange(row, c).setValue(v !== '' && isFinite(v) ? Number(v) : v ? "'" + v : ''); return; }
    if (k === 'level') { sh.getRange(row, c).setValue(v); return; }        // "5 Years" must match the dropdown exactly
    if (k === 'priority') v = PL_PRI[v] || '';
    if (k === 'repeat') v = v ? v.charAt(0) + v.slice(1).toLowerCase() : '';
    if (k === 'due') {
      var d = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      sh.getRange(row, c).setNumberFormat('ddd dd mmm yyyy').setValue(d ? Math.round((Date.UTC(+d[1], d[2] - 1, +d[3]) - Date.UTC(1899, 11, 30)) / 86400000) : '');
    } else if (k === 'time') {
      var t = v.match(/^(\d{2}):(\d{2})$/);
      sh.getRange(row, c).setNumberFormat('h:mm').setValue(t ? (+t[1] * 60 + +t[2]) / 1440 : '');
    } else plannerPut(sh, row, c, v);
  });
}
