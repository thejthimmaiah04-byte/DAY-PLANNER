/* Everything ARC says aloud goes through here. In the Android app the web view cannot speak, so the phone's own
   speech engine is used (ArcSpeech in Speech.java). In a browser it is the browser's speech. */
const Speech = (() => {
  const N = window.ArcSpeech || null, web = !N && 'speechSynthesis' in window;
  const tag = v => String(v.lang || '').toLowerCase().replace('_', '-');
  const indian = v => tag(v).startsWith('en-in');
  const good = v => /natural|neural|premium|enhanced/i.test(v.name);
  let list = [], cur = null, seq = 0, offlineOnly = false;
  const wait = ms => new Promise(r => setTimeout(r, ms));

  /* The phone lists the same voice twice (-local and -network) and a duplicate per language. Show each once,
     and prefer the copy stored on the phone: it starts at once and needs no internet. */
  function tidy(raw) {
    const by = new Map();
    for (const v of raw) {
      const key = v.name.replace(/-(local|network)$/, ''), old = by.get(key);
      if (!old || (old.online && !v.online)) by.set(key, v);
    }
    const all = [...by.values()];
    return all.filter(v => !/-language$/i.test(v.name) || !all.some(o => o !== v && tag(o) === tag(v) && !/-language$/i.test(o.name)));
  }
  function refresh() {
    try {
      const raw = N ? JSON.parse(N.voices() || '[]')
        : web ? speechSynthesis.getVoices().map(v => ({ name: v.name, lang: v.lang, online: !v.localService, def: v.default, v })) : [];
      const en = raw.filter(v => tag(v).startsWith('en'));
      list = (N ? tidy(en) : en).sort((a, b) => (indian(b) - indian(a)) || (good(b) - good(a)) || tag(a).localeCompare(tag(b)) || a.name.localeCompare(b.name));
    } catch (e) { logErr(e); }
    return list;
  }
  /* The choice belongs to this device: a laptop voice does not exist on the phone. */
  const chosen = () => { const k = localStorage.getItem('arc.voice'); return k === null ? (prefs.voiceName || '') : k; };
  function auto(l) {
    return l.find(v => indian(v) && good(v)) || l.find(v => indian(v) && !v.online) || l.find(indian) || l.find(good)
      || l.find(v => /google/i.test(v.name)) || l.find(v => v.def) || l.find(v => !v.online) || l[0] || null;
  }
  function pick() {
    if (!list.length) refresh();
    const l = offlineOnly && list.some(v => !v.online) ? list.filter(v => !v.online) : list;
    return l.find(v => v.name === chosen()) || auto(l);
  }
  function options() {
    const names = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })(), count = {};
    return list.map(v => {
      let label = v.name.replace(/Microsoft |Google /, '');
      if (N) {
        const reg = (tag(v).split('-')[1] || '').toUpperCase(); let place = 'English';
        try { if (reg && names) place = names.of(reg); } catch { /* unknown region */ }
        count[place] = (count[place] || 0) + 1;
        label = place + ' · Voice ' + count[place];
      }
      return { value: v.name, label: label + (good(v) ? ' ★' : '') + (N && v.online ? ' (needs internet)' : '') };
    });
  }

  const finish = r => { const c = cur; if (!c) return; cur = null; clearTimeout(c.tm); c.resolve(r); };
  const length = (text, rate) => 8000 + text.length * 130 / rate;      // longest it can reasonably take
  // Java calls this: start, done, stopped, error
  window.arcSpeechEvent = (id, what) => {
    if (!cur || cur.id !== id) return;
    if (what === 'start') { clearTimeout(cur.tm); cur.tm = setTimeout(() => { if (N) N.stop(); finish('failed'); }, cur.max); }
    else finish(what === 'done' ? 'done' : what === 'stopped' ? 'stopped' : 'failed');
  };
  function once(text, voice) {
    const rate = Number(prefs.rate) || 0.95, id = 'u' + (++seq);
    return new Promise(resolve => {
      cur = { id, resolve, max: length(text, rate), tm: 0 };
      const ev = w => window.arcSpeechEvent(id, w);
      cur.tm = setTimeout(() => { if (cur && cur.id === id) { if (N) N.stop(); else speechSynthesis.cancel(); finish('failed'); } }, 10000);   // never started
      if (N) { N.speak(id, text, voice ? voice.name : '', rate); return; }
      const u = cur.u = new SpeechSynthesisUtterance(text);            // kept in cur: Chrome loses the end event otherwise
      if (voice) { u.voice = voice.v; u.lang = voice.lang; } else u.lang = 'en-IN';
      u.rate = rate; u.pitch = 1;
      u.onstart = () => ev('start'); u.onend = () => ev('done');
      u.onerror = e => ev(e.error === 'canceled' || e.error === 'interrupted' ? 'stopped' : 'error');
      speechSynthesis.speak(u);
    });
  }
  function halt() {
    if (N) N.stop(); else if (web) speechSynthesis.cancel();
    finish('stopped');
  }
  const stop = () => { seq++; halt(); };                               // also ends a sentence that is still waiting to start
  /* Resolves 'done', 'stopped' or 'failed'. */
  async function speak(text) {
    text = String(text || '').trim();
    if (!text) return 'done';
    if (!N && !web) return 'failed';
    const mine = ++seq, old = () => seq !== mine;
    if (cur || (web && (speechSynthesis.speaking || speechSynthesis.pending))) { halt(); await wait(60); if (old()) return 'stopped'; }
    for (let i = 0; !refresh().length && i < 10; i++) { await wait(150); if (old()) return 'stopped'; }   // the list arrives late
    const v = pick();
    const r = await once(text, v);
    if (r !== 'failed' || !v || !v.online || offlineOnly) return r;
    offlineOnly = true;                                                // an online voice failed: use one stored on the device
    return once(text, pick());
  }
  if (web) { refresh(); speechSynthesis.onvoiceschanged = () => { refresh(); if (typeof populateVoicePanel === 'function') populateVoicePanel(); }; }
  window.addEventListener('online', () => { offlineOnly = false; });
  return { speak, stop, refresh, pick, options, chosen, native: !!N, able: !!N || web,
    choose: n => { localStorage.setItem('arc.voice', n); offlineOnly = false; },
    hasIndian: () => list.some(indian), hasGood: () => list.some(good),
    muted: () => { try { return !!N && N.volume() === 0; } catch { return false; } },
    awake: on => { try { if (N) N.awake(on); } catch (e) { logErr(e); } },
    settings: () => { if (N) N.settings(); } };
})();
