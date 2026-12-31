/* Android app only. The web view writes localStorage to disk late, so a change could be lost when the app was
   closed soon after. Every change is therefore also written at once to the app's own files (ArcStore), and the
   newer of the two copies is used at start. 'arc.rev' counts changes and tells which copy is newer. */
(function keepSafe() {
  const N = window.ArcStore, native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  if (!N && !native) return;
  const P = Storage.prototype, set = P.setItem, remove = P.removeItem, clear = P.clear, L = window.localStorage, REV = 'arc.rev';
  const rev = () => Number(L.getItem(REV)) || 0;
  const seed = () => { N.clear(); for (let i = 0; i < L.length; i++) { const k = L.key(i); if (k !== REV && !N.set(k, L.getItem(k))) return; } N.set(REV, String(rev())); };
  if (N) try {
    const kept = JSON.parse(N.load() || '{}');
    if (REV in kept && Number(kept[REV]) >= rev()) {
      const gone = []; for (let i = 0; i < L.length; i++) if (!(L.key(i) in kept)) gone.push(L.key(i));
      gone.forEach(k => remove.call(L, k));
      for (const k of Object.keys(kept)) if (L.getItem(k) !== kept[k]) set.call(L, k, kept[k]);
    } else { if (!rev()) set.call(L, REV, '1'); seed(); }
  } catch (e) { console.error('ArcStore', e); }
  const bump = write => {
    const n = String(rev() + 1); set.call(L, REV, n);
    if (!N) return;                                  // counted, so the next start knows this copy is newer
    if (write() && N.set(REV, n)) return;
    N.remove(REV);                                   // this file copy is incomplete: do not trust it at the next start
    throw new Error('This phone is out of storage for ARC.');
  };
  P.setItem = function (k, v) {
    if (this !== L) return set.call(this, k, v);
    k = String(k); v = String(v); if (L.getItem(k) === v) return;
    set.call(L, k, v); bump(() => N.set(k, v));
  };
  P.removeItem = function (k) {
    if (this !== L) return remove.call(this, k);
    k = String(k); if (L.getItem(k) === null) return;
    remove.call(L, k); bump(() => N.remove(k));
  };
  P.clear = function () {
    if (this !== L) return clear.call(this);
    const n = rev(); clear.call(L); set.call(L, REV, String(n)); bump(() => N.clear());
  };
})();
