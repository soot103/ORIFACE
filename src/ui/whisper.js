export function createWhisper() {
  const el = document.getElementById('whisper');
  let timer = null;
  let pending = null;

  function show(text, ms = 4200) {
    el.textContent = text;
    el.classList.add('on');
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      el.classList.remove('on');
      timer = null;
      if (pending) {
        const next = pending;
        pending = null;
        show(next.text, next.ms);
      }
    }, ms);
  }

  return function whisper(text, ms) {
    if (timer) {
      // The newest message wins; stale milestones are dropped rather than
      // delivered minutes after the thing they describe.
      pending = { text, ms };
      return;
    }
    show(text, ms);
  };
}
