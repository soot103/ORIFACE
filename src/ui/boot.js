// The arrival: a text-free screen whose only job is to unlock the audio
// context and hand the room over.

let seenIntro = false;

export function playArrival({ onFirstInput } = {}) {
  return new Promise((resolve) => {
    const host = document.getElementById('arrival');
    if (!host) {
      resolve();
      return;
    }
    const start = host.querySelector('.intro-start');
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const quick = seenIntro;
    seenIntro = true;

    host.hidden = false;
    host.classList.add('on');
    if (quick) host.classList.add('quick');

    let closing = false;
    let finalized = false;

    function cleanup() {
      host.removeEventListener('pointerdown', onPress);
      window.removeEventListener('keydown', onKey);
      if (start) start.removeEventListener('click', onStart);
    }

    async function finish(e) {
      if (closing) return;
      closing = true;
      if (e && e.preventDefault) e.preventDefault();
      cleanup();
      host.classList.add('leaving');
      const audio = onFirstInput
        ? Promise.resolve().then(onFirstInput).catch((err) => console.error(err))
        : Promise.resolve();
      const wait = reduced ? 60 : quick ? 240 : 480;
      await Promise.race([audio, new Promise((r) => setTimeout(r, wait + 1400))]);
      await new Promise((r) => setTimeout(r, wait));
      if (!finalized) {
        finalized = true;
        host.classList.remove('on', 'leaving', 'quick');
        host.hidden = true;
        resolve();
      }
    }

    function onPress(e) { finish(e); }
    function onStart(e) {
      e.stopPropagation();
      finish(e);
    }
    function onKey(e) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') finish(e);
    }

    host.addEventListener('pointerdown', onPress);
    window.addEventListener('keydown', onKey);
    if (start) start.addEventListener('click', onStart);
  });
}
