// Controls: a slab dial with a glow arc, a single-block selector, a flat switch.

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function valueText(def, v, organ) {
  // An organ may know a parameter's real scale better than the generic table:
  // a display should say what the sound will do, not what a formula guessed.
  if (typeof def.paramText === 'function') {
    const text = def.paramText(v, organ && organ.inst, organ && organ.engine);
    if (text != null) return text;
  }
  if (def.unit) return `${def.min < 0 && v > 0 ? '+' : ''}${Math.round(v)}${def.unit}`;
  switch (def.fmt) {
    case 'pct': return `${Math.round(v * 100)}%`;
    case 'bits': return `${Math.round(16 - v * 15)}BIT`;
    case 'int': return String(Math.round(v));
    default: return Math.abs(v) >= 10 ? String(Math.round(v)) : v.toFixed(2);
  }
}

function quantise(def, v) {
  const step = def.step || 0;
  const q = step ? Math.round(v / step) * step : v;
  return clamp(q, def.min, def.max);
}

const ARC_LEN = 2 * Math.PI * 18;
const ARC_SPAN = ARC_LEN * 0.75;

export function createKnob(def, value, onInput, organ) {
  const el = document.createElement('div');
  el.className = 'knob';
  el.tabIndex = 0;
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', def.label);
  el.setAttribute('aria-valuemin', String(def.min));
  el.setAttribute('aria-valuemax', String(def.max));
  el.innerHTML = `
    <svg class="knob-arc" viewBox="0 0 44 44" aria-hidden="true">
      <circle class="arc-track" cx="22" cy="22" r="18"></circle>
      <circle class="arc-value" cx="22" cy="22" r="18"></circle>
    </svg>
    <div class="knob-dial"><div class="knob-notch"></div></div>`;

  const dial = el.querySelector('.knob-dial');
  const notch = el.querySelector('.knob-notch');
  const arc = el.querySelector('.arc-value');
  arc.style.strokeDasharray = `0 ${ARC_LEN}`;
  let current = value;
  let drag = null;

  function paint() {
    const span = def.max - def.min || 1;
    const pos = clamp((current - def.min) / span, 0, 1);
    const deg = -135 + pos * 270;
    const stepped = Math.round(deg / 15) * 15;
    notch.style.transform = `rotate(${stepped}deg)`;
    arc.style.strokeDasharray = `${(ARC_SPAN * pos).toFixed(2)} ${ARC_LEN}`;
    el.setAttribute('aria-valuenow', String(Math.round(current * 100) / 100));
    el.setAttribute('aria-valuetext', valueText(def, current, organ));
  }

  function apply(v, silent) {
    const next = quantise(def, v);
    if (next === current) return;
    current = next;
    paint();
    if (!silent) onInput(current);
  }

  let move = null;

  function end() {
    drag = null;
    el.classList.remove('dragging');
    const row = el.closest('.prow');
    if (row) row.classList.remove('dragging');
    if (move) {
      window.removeEventListener('pointermove', move);
      move = null;
    }
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
  }

  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.focus();
    el.classList.add('dragging');
    const row = el.closest('.prow');
    if (row) row.classList.add('dragging');
    try { el.setPointerCapture(e.pointerId); } catch { /* synthetic or stale pointer */ }
    drag = { y: e.clientY, v: current };
    // Track on the window as well as through capture, so a lost capture
    // (or a synthetic pointer) cannot strand the drag.
    move = (ev) => {
      if (!drag) return;
      const span = def.max - def.min || 1;
      const scale = ev.shiftKey ? 0.16 : 1;
      apply(drag.v + ((drag.y - ev.clientY) / 150) * span * scale);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });

  el.addEventListener('lostpointercapture', end);

  el.addEventListener('dblclick', (e) => {
    e.preventDefault();
    apply(def.def);
  });

  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const step = (def.step || (def.max - def.min) / 100) * (e.shiftKey ? 0.2 : 1);
    apply(current + (e.deltaY > 0 ? -step : step));
  }, { passive: false });

  el.addEventListener('keydown', (e) => {
    const step = def.step || (def.max - def.min) / 100;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); apply(current + step * (e.shiftKey ? 5 : 1)); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); apply(current - step * (e.shiftKey ? 5 : 1)); }
    if (e.key === 'Home') { e.preventDefault(); apply(def.min); }
    if (e.key === 'End') { e.preventDefault(); apply(def.max); }
  });

  paint();
  return {
    el,
    set(v) {
      current = quantise(def, v);
      paint();
    },
    get() { return current; },
  };
}

// Waveform drawings for the selector. Text only where a drawing would lie.
const WAVES = {
  SIN: 'M2 9 Q5 3 9 9 T16 9',
  TRI: 'M2 12 L6 4 L10 12 L14 4 L18 12',
  SAW: 'M2 12 L8 4 L8 12 L14 4 L14 12 L18 6',
  SQR: 'M2 12 L2 4 L7 4 L7 12 L12 12 L12 4 L18 4',
  PLS: 'M2 12 L2 4 L5 4 L5 12 L11 12 L11 4 L13 4 L13 12 L18 12',
  BRK: 'M2 9 L4 3 L6 11 L9 5 L11 12 L13 6 L16 9 L18 4',
  STP: 'M2 12 L2 7 L6 7 L6 4 L10 4 L10 9 L14 9 L14 6 L18 6',
  RND: 'M2 8 L4 4 L6 11 L8 6 L10 9 L12 3 L14 8 L16 5 L18 9',
  CALM: 'M3 10 Q9 5 17 10',
  WIDE: 'M2 10 Q9 2 18 10 Q11 14 2 10',
  TEETH: 'M2 7 L4 11 L6 7 L8 11 L10 7 L12 11 L14 7 L16 11 L18 7',
  SLEEP: 'M3 9 L17 9',
};

function paintPick(pick, label) {
  pick.replaceChildren();
  const wave = WAVES[label];
  if (wave) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 20 16');
    svg.setAttribute('class', 'spick-glyph');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', wave);
    svg.appendChild(path);
    pick.appendChild(svg);
    pick.dataset.glyph = '1';
  } else {
    const span = document.createElement('span');
    span.className = 'spick-label';
    span.textContent = label;
    pick.appendChild(span);
  }
  pick.setAttribute('aria-label', label);
  pick.title = label;
}

export function createStepper(def, value, onInput) {
  const el = document.createElement('div');
  el.className = 'stepper';
  const pick = document.createElement('button');
  pick.className = 'spick';
  pick.type = 'button';
  el.appendChild(pick);
  let index = Math.round(value);

  function paint() {
    const label = def.options[index] || '—';
    paintPick(pick, label);
    pick.setAttribute('data-q', String(index));
  }
  function step(d) {
    index = (index + d + def.options.length) % def.options.length;
    paint();
    onInput(index);
  }
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  pick.addEventListener('click', () => step(1));
  pick.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    step(-1);
  });
  pick.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); step(1); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); step(-1); }
  });
  paint();
  return {
    el,
    set(v) { index = Math.round(v); paint(); },
  };
}

export function createToggle(def, value, onInput) {
  const el = document.createElement('button');
  el.className = 'toggle';
  el.type = 'button';
  let on = value >= 0.5;
  let available = true;
  let gateReason = '';

  function paint() {
    const waiting = !available;
    el.classList.toggle('on', on);
    el.classList.toggle('gated', waiting);
    // An on switch can always be turned off; a gated off switch cannot be
    // turned on until its clock is present.
    el.disabled = waiting && !on;
    el.setAttribute('aria-pressed', String(on));
    el.textContent = on ? 'ON' : 'OFF';
    el.setAttribute('aria-label', `${def.label} ${on ? 'ON' : 'OFF'}${waiting ? ` — ${gateReason}` : ''}`);
    el.title = waiting ? `${gateReason}${on ? ' It is on; click to turn it off.' : ''}` : '';
  }

  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.addEventListener('click', () => {
    on = !on;
    paint();
    onInput(on ? 1 : 0);
  });
  paint();
  return {
    el,
    set(v) { on = v >= 0.5; paint(); },
    setEnabled(ok, reason = '') {
      available = !!ok;
      gateReason = reason;
      paint();
    },
  };
}

export function createParam(def, value, onInput, organ) {
  const row = document.createElement('div');
  row.className = 'prow';
  row.dataset.kind = def.kind || 'knob';

  const label = document.createElement('span');
  label.className = 'plabel';
  label.textContent = def.label;
  const val = document.createElement('span');
  val.className = 'pvalue';

  let ctrl;
  if (def.kind === 'step') {
    ctrl = createStepper(def, value, (v) => { update(v); onInput(v); });
    val.textContent = '';
  } else if (def.kind === 'toggle') {
    ctrl = createToggle(def, value, (v) => { update(v); onInput(v); });
    val.textContent = '';
  } else {
    ctrl = createKnob(def, value, (v) => { update(v); onInput(v); }, organ);
    val.textContent = valueText(def, value, organ);
  }

  function update(v) {
    if (def.kind === 'knob') val.textContent = valueText(def, v, organ);
  }

  if (def.kind === 'knob') {
    // The label sits above the dial and the readout directly below it.
    row.append(label, ctrl.el, val);
  } else {
    const text = document.createElement('div');
    text.className = 'ptext';
    text.append(label, val);
    row.append(text, ctrl.el);
  }
  row.set = (v) => {
    ctrl.set(v);
    update(v);
  };
  row.setEnabled = (enabled, reason) => {
    if (ctrl.setEnabled) ctrl.setEnabled(enabled, reason);
  };
  return row;
}
