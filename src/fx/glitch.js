// Glitch is an event, not a texture. One major event at a time; every event
// has a cause. Effects only touch borders, shadows, cables, glyphs, the
// background and the wordmark — never a label or a value.

import { getSettings } from './settings.js';

export function createGlitch({ wordmark, ocean, isPlaying }) {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let majorUntil = 0;
  let lastMinor = 0;
  let spawnUntil = 0;

  const enabled = () => getSettings().glitch !== 'off';

  function minor(el, cls, ms) {
    if (!el || !enabled()) return;
    const now = performance.now();
    if (now - lastMinor < 40) return;
    lastMinor = now;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), ms);
  }

  /** A cable landed: one frame of RGB split on the border and shadow. */
  function connect(a, b) {
    if (!enabled()) return;
    // Both ends flash. The pair is one event, so the global minor throttle is
    // lifted between the two halves.
    if (a) {
      minor(a, 'glitch-rgb', 180);
      lastMinor = 0;
    }
    if (b) minor(b, 'glitch-rgb', 180);
  }

  /** A module is overloading. Heavy, and on the wordmark too. */
  function clip(el) {
    if (!el || !enabled()) return;
    const now = performance.now();
    if (now < majorUntil) return;
    majorUntil = now + 520;
    el.classList.remove('glitch-clip');
    void el.offsetWidth;
    el.classList.add('glitch-clip');
    setTimeout(() => el.classList.remove('glitch-clip'), 520);
    if (wordmark) minor(wordmark, 'glitch-rgb-text', 420);
  }

  /** Clock downbeat: a horizontal tear on the background only. The ocean
   *  replaces the tear with a one-frame flash under reduced motion. */
  function tear() {
    if (!enabled()) return;
    const now = performance.now();
    if (now < majorUntil) return;
    majorUntil = now + 140;
    if (ocean) ocean.tear();
  }

  /** Module spawned: slice materialize (LOW), plus a short RGB split (HIGH). */
  function spawn(el) {
    if (!el) return;
    const mode = getSettings().glitch;
    if (mode === 'off' || reduced) return;
    // While RUN, LOW keeps its glitches to cables, background and clipping.
    if (mode === 'low' && isPlaying && isPlaying()) return;
    // Loading a whole patch must not materialize every panel at once.
    const now = performance.now();
    if (now < spawnUntil) return;
    spawnUntil = now + 140;
    el.classList.remove('materialising');
    void el.offsetWidth;
    el.classList.add('materialising');
    setTimeout(() => el.classList.remove('materialising'), 340);
    if (mode === 'high') {
      setTimeout(() => {
        if (el.isConnected) minor(el, 'glitch-rgb', 180);
      }, 320);
    }
  }

  return { connect, clip, tear, spawn };
}
