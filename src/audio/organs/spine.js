import { constant, gain, clamp } from '../param.js';
import { ink, lime, hot, dim, ditherRect, bone } from '../../palette.js';

const DIVISIONS = [
  { label: '1/1', pulses: 16 },
  { label: '1/2', pulses: 8 },
  { label: '1/4', pulses: 4 },
  { label: '1/8', pulses: 2 },
  { label: '1/16', pulses: 1 },
];

const NAMES = ['A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#'];
const NOTE_MIN = -12;
const NOTE_MAX = 12;

function noteName(st) {
  if (st === 'rest') return '·';
  const n = Math.round(st);
  const i = ((n % 12) + 12) % 12;
  const oct = 2 + Math.floor((n + 9) / 12);
  return NAMES[i] + oct;
}

function isRest(v) {
  return v === 'rest' || v === null || v === undefined;
}

// Old patches stored steps as -1..1 floats; new format stores semitone ints or 'rest'.
function normalizeSteps(raw) {
  const src = Array.isArray(raw) ? raw : [];
  const out = [];
  for (let i = 0; i < 8; i++) {
    const v = src[i];
    if (isRest(v)) {
      out.push('rest');
    } else if (Number.isFinite(v)) {
      // Heuristic: legacy values are fractional (-0.25, 0.8 etc). New are integer semitones.
      if (!Number.isInteger(v) && Math.abs(v) <= 1) {
        out.push(clamp(Math.round(v * 12), NOTE_MIN, NOTE_MAX));
      } else {
        out.push(clamp(Math.round(v), NOTE_MIN, NOTE_MAX));
      }
    } else {
      out.push(0);
    }
  }
  return out;
}

export const spine = {
  type: 'spine',
  name: 'SPINE',
  sub: 'SEQ',
  needsClock: true,
  syncPort: 'clock',
  w: 248,
  display: 'bars',
  displaySize: [216, 56],
  inputs: [
    { key: 'clock', label: 'CLK' },
    { key: 'reset', label: 'RST' },
  ],
  outputs: [
    { key: 'cv', label: 'CV' },
    { key: 'gate', label: 'GATE' },
  ],
  params: [
    { key: 'length', kind: 'knob', label: 'STEPS', min: 1, max: 8, step: 1, def: 8, fmt: 'int' },
    { key: 'division', kind: 'step', label: 'RATE', options: DIVISIONS.map((d) => d.label), def: 4 },
    { key: 'swing', kind: 'knob', label: 'SWING', min: 0, max: 1, def: 0, fmt: 'pct' },
    { key: 'sync', kind: 'toggle', label: 'SYNC', def: 1 },
  ],
  data: { steps: [0, 3, 7, 12, 7, 3, 0, -5] },
  build(ctx, api) {
    const p = api.inst.params;
    const cv = constant(ctx, 0);
    const gateSrc = constant(ctx, 0);
    const outCv = gain(ctx, 1);
    const outGate = gain(ctx, 1);
    cv.connect(outCv);
    gateSrc.connect(outGate);

    const steps = normalizeSteps(api.inst.data.steps);
    api.inst.data.steps = steps;
    let index = 0;
    let playhead = 0;
    let swingCount = 0;
    let offStep = null;
    let cvLen = 0;
    let cvSwing = 0;
    const lenNow = () => clamp(Math.round(p.length + cvLen * 6), 1, 8);
    const swingNow = () => clamp(p.swing + cvSwing * 0.5, 0, 1);

    api.gate('clock', (on) => {
      if (on) fire(ctx.currentTime + 0.004, 60 / Math.max(20, api.engine.bpm) / 4);
    });

    api.gate('reset', (on) => {
      if (on) {
        index = 0;
        playhead = 0;
        swingCount = 0;
      }
    });

    function fire(time, sixteenth) {
      const len = lenNow();
      const pulses = DIVISIONS[Math.round(p.division)] || DIVISIONS[4];
      const dur = sixteenth * pulses.pulses;
      const swing = swingNow();
      let t = time;
      if (swing > 0.01 && swingCount % 2 === 1) t += dur * swing * 0.33;
      playhead = index % len;
      const step = steps[playhead];
      if (isRest(step)) {
        // Rest: hold last pitch, no gate.
        gateSrc.offset.setValueAtTime(0, t);
      } else {
        const st = clamp(Math.round(step), NOTE_MIN, NOTE_MAX);
        const v = st / 12; // 1.0 per octave, matches WHEEZER's 1200c/volt detune
        cv.offset.setValueAtTime(v, t);
        gateSrc.offset.setValueAtTime(1, t);
        // Half the step is a hole in one instant. Hold the gate across the
        // audible part of the step so the wire shows what the ear hears.
        gateSrc.offset.setValueAtTime(0, t + Math.max(0.05, Math.min(dur, 0.3)));
      }
      index = (index + 1) % 64;
      swingCount++;
    }

    function tick({ time, index: i, sixteenth }) {
      // SYNC off means the sequence only moves when something is sewn into CLK.
      if (p.sync < 0.5) return;
      if (api.engine.isPatched(api.inst.id, 'clock')) return;
      const pulses = DIVISIONS[Math.round(p.division)] || DIVISIONS[4];
      if (i % pulses.pulses !== 0) return;
      fire(time, sixteenth);
    }
    offStep = api.engine.on('step', tick);

    api.inst.actions = {
      poke(i, v) {
        // v is -1..1 from the display drag. Map to semitones; bottom strip = rest.
        if (v <= -0.92) {
          steps[i] = 'rest';
        } else {
          // Map [-0.92, 1] to [NOTE_MIN, NOTE_MAX]
          const t = (v + 0.92) / 1.92;
          const st = clamp(Math.round(NOTE_MIN + t * (NOTE_MAX - NOTE_MIN)), NOTE_MIN, NOTE_MAX);
          steps[i] = st;
        }
        api.engine.emit('module-data', api.inst);
      },
    };

    return {
      outputs: { cv: outCv, gate: outGate },
      mods: {
        length: { read: (m) => { cvLen = m.value; } },
        swing: { read: (m) => { cvSwing = m.value; } },
      },
      dispose() {
        offStep && offStep();
      },
      render(g, w, h) {
        g.clearRect(0, 0, w, h);
        g.fillStyle = ink();
        g.fillRect(0, 0, w, h);
        const len = lenNow();
        const bw = Math.floor(w / 8);
        const nameH = 12;
        const plotH = h - nameH - 4;

        // faint center line (A / 0 semitones)
        const mid = 2 + Math.round(plotH / 2);
        g.fillStyle = dim();
        g.fillRect(0, mid, w, 1);

        for (let i = 0; i < 8; i++) {
          const x = i * bw;
          const active = i < len;
          const step = steps[i];
          const rest = isRest(step);
          const st = rest ? 0 : clamp(Math.round(step), NOTE_MIN, NOTE_MAX);
          const colW = bw - 3;

          // note block
          if (!rest) {
            const t = (st - NOTE_MIN) / (NOTE_MAX - NOTE_MIN);
            const y = 2 + Math.round((1 - t) * (plotH - 6));
            if (active) {
              g.fillStyle = lime();
              g.fillRect(x + 1, y, colW, 5);
            } else {
              ditherRect(g, x + 1, y, colW, 5, 0.5, dim(), ink());
            }
          } else {
            // rest marker at bottom
            const y = 2 + plotH - 5;
            if (active) {
              g.fillStyle = dim();
              g.fillRect(x + 4, y, Math.max(2, colW - 6), 2);
            }
          }

          // step column separator / playhead
          if (api.engine.playing && active && i === playhead % Math.max(1, len)) {
            g.fillStyle = hot();
            g.fillRect(x, 0, colW + 1, 2);
          }

          // note name
          g.fillStyle = active ? bone() : dim();
          g.font = '8px monospace';
          g.textAlign = 'center';
          g.textBaseline = 'bottom';
          const label = rest ? 'REST' : noteName(st);
          g.fillText(label, x + Math.floor(colW / 2) + 1, h - 1);
        }
      },
    };
  },
};
