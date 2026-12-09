// One builder for the five preferences. The SET card in the instrument and the
// dev page both use it, so a row looks and behaves the same in both places.

function row(name, control) {
  const el = document.createElement('div');
  el.className = 'set-row';
  const label = document.createElement('span');
  label.className = 'set-name';
  label.textContent = name;
  el.append(label, control);
  return el;
}

function field(fieldDef, value, onChange) {
  if (fieldDef.kind === 'slider') {
    const input = document.createElement('input');
    input.type = 'range';
    input.className = 'set-range';
    input.min = String(fieldDef.min);
    input.max = String(fieldDef.max);
    input.step = String(fieldDef.step);
    input.value = String(value);
    input.setAttribute('aria-label', fieldDef.name);
    const read = document.createElement('span');
    read.className = 'set-val';
    read.textContent = fieldDef.fmt(value);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      read.textContent = fieldDef.fmt(v);
      onChange(v);
    });
    const wrap = document.createElement('div');
    wrap.className = 'dev-slider';
    wrap.append(input, read);
    return { el: wrap, paint(v) { input.value = String(v); read.textContent = fieldDef.fmt(v); } };
  }

  if (fieldDef.kind === 'toggle') {
    const button = document.createElement('button');
    button.className = 'toggle';
    button.type = 'button';
    button.addEventListener('click', () => onChange(!button.classList.contains('on')));
    return {
      el: button,
      paint(v) {
        const on = !!v;
        button.classList.toggle('on', on);
        button.textContent = on ? 'ON' : 'OFF';
        button.setAttribute('aria-pressed', String(on));
      },
    };
  }

  const seg = document.createElement('div');
  seg.className = 'seg';
  const buttons = (fieldDef.options || []).map((opt) => {
    const b = document.createElement('button');
    b.className = 'seg-btn';
    b.type = 'button';
    b.dataset.opt = opt;
    b.textContent = opt.toUpperCase();
    b.addEventListener('click', () => onChange(opt));
    seg.appendChild(b);
    return b;
  });
  return {
    el: seg,
    paint(v) {
      for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.opt === v));
    },
  };
}

/**
 * Build every control from FIELDS. `commit(key, value)` runs on each change and
 * `painted` runs after a row is redrawn. The returned `paint(settings)` shows
 * values that were set somewhere else.
 */
export function buildSettingsRows(fields, settings, commit, painted) {
  const controls = new Map();
  const list = document.createElement('div');
  list.className = 'set-list';
  for (const def of fields) {
    const held = field(def, settings[def.key], (v) => {
      commit(def.key, v);
      controls.get(def.key).paint(v);
      if (painted) painted(def.key, v);
    });
    held.paint(settings[def.key]);
    controls.set(def.key, held);
    list.appendChild(row(def.name, held.el));
  }
  return {
    list,
    paint(next) {
      for (const [key, held] of controls) held.paint(next[key]);
    },
  };
}
