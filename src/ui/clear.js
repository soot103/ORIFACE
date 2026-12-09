// The CLEAR control: a destructive button with a two-click guard.
// One owner for the label, title, aria state and the disarm timer.

export function createClearControl({
  button,
  status,
  isRoomEmpty,
  clear,
  whisper,
  armMs = 3000,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let armed = false;
  let timer = 0;

  function announce(text) {
    if (status) status.textContent = text;
  }

  function paint() {
    button.classList.toggle('armed', armed);
    button.textContent = armed ? 'CLEAR ALL?' : 'CLEAR';
    button.title = armed
      ? 'click again to remove every organ'
      : 'remove every organ (click twice)';
    // The visible label must be part of the name (WCAG Label in Name), so a
    // voice-control user can say exactly what the button shows.
    button.setAttribute(
      'aria-label',
      armed
        ? 'CLEAR ALL? — click again to remove every organ'
        : 'CLEAR — remove every organ from the room',
    );
  }

  function disarm() {
    if (timer) {
      clearTimer(timer);
      timer = 0;
    }
    if (!armed) return;
    armed = false;
    paint();
  }

  function press() {
    if (isRoomEmpty()) {
      disarm();
      announce('');
      whisper('The room is already empty.');
      return;
    }
    if (!armed) {
      armed = true;
      paint();
      announce('CLEAR ALL? Click again to remove every organ.');
      timer = setTimer(() => {
        timer = 0;
        armed = false;
        paint();
        announce('CLEAR cancelled.');
      }, armMs);
      return;
    }
    disarm();
    announce('');
    clear();
    whisper('Room cleared. KEPT patches are in PATCHES.');
  }

  paint();
  button.addEventListener('click', press);
  return {
    get armed() { return armed; },
  };
}
