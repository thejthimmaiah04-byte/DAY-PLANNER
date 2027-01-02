/* Dictation that goes on until the person presses Done. Speech recognisers stop by themselves at every pause, so each
   stop is followed by a new start and the pieces are joined. Android app: the phone's recogniser (Listen.java, ArcListen).
   Browser: its own speech recognition. Nothing that was heard is thrown away when a recogniser stops or fails. */
const LS_NEW = /^(?:(?:and |then |also |next )*(?:i (?:need|have|want) to |please |remind me|add|call|send|buy|write|email|review|book|schedule|finish|prepare|check|pay|read|submit|update|clean|fix|visit|meet|draft|order|print|pick|renew|follow|get|make|ask|talk|speak|message|start|complete|arrange|confirm|upload|share|inform|collect|deliver|install|create|discuss|scan|test|measure|process|track)\b|(?:next|new|another|second|third) task\b)/i;
const LS_OPEN = /\b(?:to|the|a|an|and|or|of|for|with|at|on|in|by|from|my|about|then|also|please|not|is|will|should|must|can|could|i)$/i;
/* After a pause: a new task if the next words start like one, otherwise the same sentence goes on. */
function joinSpeech(a, b, plain) {
  a = String(a || '').trim().replace(/\b([ap])\.\s?m\.?$/i, '$1m'); b = String(b || '').trim();      // the dot of "p.m." does not end a sentence
  if (!a || !b) return a || b;
  if (plain || /[.!?,;:]$/.test(a) || LS_OPEN.test(a) || a.split(/[.!?]\s*/).pop().split(' ').length < 2 || !LS_NEW.test(b)) return a + ' ' + b;
  return a + '. ' + b.charAt(0).toUpperCase() + b.slice(1);
}
const Dictate = (() => {
  const N = window.ArcListen || null, SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const flat = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  let s = null, seq = 0;
  const whole = x => joinSpeech(joinSpeech(x.base, x.sess, x.plain), x.part, x.plain);
  const show = x => { if (s === x && x.onText) x.onText(whole(x)); };
  /* Some recognisers repeat what they already gave, others begin again from nothing after a pause. */
  const add = (have, next, plain) => !have || flat(next).startsWith(flat(have)) ? next : joinSpeech(have, next, plain);
  function partial(x, t) {
    t = String(t || '').trim(); if (!t) return;
    const old = flat(x.part).split(' '), now = flat(t).split(' ');
    if (old.length >= 3 && now.length * 2 <= old.length && old[0] !== now[0]) x.sess = add(x.sess, x.part, x.plain);
    x.part = t;
    if (x.sess && flat(t).startsWith(flat(x.sess))) x.sess = '';
    show(x);
  }
  function final(x, t) { t = String(t || '').trim() || x.part; x.part = ''; if (t) x.sess = add(x.sess, t, x.plain); show(x); }
  function fold(x) { if (x.part) final(x, ''); x.base = joinSpeech(x.base, x.sess, x.plain); x.sess = ''; }
  function end(x, error) {
    if (!x || x.ended) return;
    fold(x); show(x); x.ended = true; clearTimeout(x.tm);
    if (s === x) s = null;
    if (x.resolve) x.resolve(x.base);
    else if (x.onEnd) x.onEnd(error || '');
  }
  // Java calls this: ready, partial, final, again (a new session follows), finished, error
  window.arcListenEvent = (id, what, data) => {
    const x = s; if (!x || x.id !== id) return;
    if (what === 'ready') { if (!x.ready) { x.ready = true; if (x.onReady) x.onReady(); } }
    else if (what === 'partial') partial(x, data);
    else if (what === 'final') final(x, data);
    else if (what === 'again') { fold(x); show(x); }
    else end(x, what === 'error' ? data : '');
  };
  function browser(x) {
    const phone = /android|iphone|ipad/i.test(navigator.userAgent);
    let fails = 0;
    const session = () => {
      const r = x.r = new SR(), at = Date.now(); let got = false, err = '';
      r.lang = 'en-IN'; r.interimResults = true; r.maxAlternatives = 1; r.continuous = !phone;     // Chrome on phones repeats itself when continuous
      r.onstart = () => window.arcListenEvent(x.id, 'ready');
      r.onresult = e => {
        got = true; fails = 0; let done = '', part = '';
        for (let i = 0; i < e.results.length; i++) { const t = e.results[i][0].transcript.trim(); if (e.results[i].isFinal) done = add(done, t, x.plain); else part += (part ? ' ' : '') + t; }
        x.sess = done; x.part = part; show(x);
      };
      r.onerror = e => { err = e.error; };
      r.onend = () => {
        if (x.ended) return;
        fold(x);
        if (x.stopping) return end(x);
        if (/not-allowed|audio-capture|language/.test(err)) return end(x, err === 'audio-capture' ? 'audio' : 'not-allowed');
        fails = !got && Date.now() - at < 1500 ? fails + 1 : err === 'network' ? fails + 1 : 0;
        if (fails > 3) return end(x, err === 'network' ? 'network' : 'failed');
        x.tm = setTimeout(() => { if (!x.ended) session(); }, fails * 400);
      };
      try { r.start(); } catch (e) { logErr(e); end(x, 'failed'); }
    };
    session();
  }
  async function start(o) {
    cancel();
    const x = s = Object.assign({ id: 'l' + (++seq), base: (o.text || '').trim(), sess: '', part: '' }, o);
    if (!N && !SR) return end(x, 'unsupported');
    if (!N) return browser(x);
    try {
      const P = window.Capacitor.Plugins.SpeechRecognition;
      let p = await P.checkPermissions(); if (p.speechRecognition !== 'granted') p = await P.requestPermissions();
      if (s !== x) return;
      if (p.speechRecognition !== 'granted') return end(x, 'not-allowed');
      Speech.awake(true); N.start(x.id, 'en-IN');
    } catch (e) { logErr(e); end(x, 'failed'); }
  }
  /* Done: waits a moment for the last words, then gives everything that was heard. */
  function stop() {
    const x = s; if (!x) return Promise.resolve(null);
    return new Promise(resolve => {
      x.resolve = resolve; x.stopping = true; clearTimeout(x.tm);
      x.tm = setTimeout(() => { quit(x); end(x); }, 3000);
      try { if (N) { Speech.awake(false); N.stop(); } else if (x.r) x.r.stop(); else end(x); } catch (e) { logErr(e); end(x); }
    });
  }
  function quit(x) { try { if (N) { Speech.awake(false); N.cancel(); } else if (x.r) x.r.abort(); } catch (e) { logErr(e); } }
  function cancel() { const x = s; if (!x) return; s = null; x.ended = true; clearTimeout(x.tm); quit(x); if (x.resolve) x.resolve(whole(x)); }
  return { start, stop, cancel, active: () => !!s };
})();
const LS_ERR = { unsupported: 'Voice is not available here. Type instead, or open ARC in Chrome.', 'not-allowed': 'The microphone is blocked. Allow it for ARC in your settings, or type instead.',
  network: 'Speech needs an internet connection.', audio: 'The microphone is in use by another app.', failed: 'The microphone stopped.' };
