// What a cable carries, and what colour that is.
//
// Continuous ports light their whole cable while signal is present. Event
// ports (clocks, gates, stepped values) stay dark and send travelling pulses.
// Every organ output must be listed below: the release audit fails on any port
// that has no kind or colour, so a new output cannot light the wrong way.

const EVENT_PORTS = new Set([
  'clock:clk', 'clock:bar',
  'spine:gate',
  'gasp:out', 'gasp:inv',
  'dice:out',
  'chance:out', 'chance:alt',
]);

/** 'event' sends pulses; 'continuous' holds a light that flows. */
export function portKind(type, port) {
  return EVENT_PORTS.has(`${type}:${port}`) ? 'event' : 'continuous';
}

const TONES = {
  'clock:clk': 'gate',
  'clock:bar': 'gate',
  'clock:ramp': 'cv',
  'spine:cv': 'seq',
  'spine:gate': 'gate',
  'dice:out': 'seq',
  'chance:out': 'gate',
  'chance:alt': 'gate',
  'gasp:out': 'cv',
  'gasp:inv': 'cv',
  'lung:bip': 'cv',
  'lung:uni': 'cv',
  'eye:env': 'cv',
  'scale:out': 'cv',
};

/** The signal colour a port owns: cyan audio, magenta CV, lime gate, violet data. */
export function portTone(type, port) {
  return TONES[`${type}:${port}`] || 'audio';
}

/** True when the port has a kind, colour and family of its own in these tables. */
export function portDeclared(type, port) {
  const key = `${type}:${port}`;
  return Object.prototype.hasOwnProperty.call(TONES, key)
    || EVENT_PORTS.has(key)
    || Object.prototype.hasOwnProperty.call(TINTS, type);
}

const TINTS = {
  wheezer: 'audio', dust: 'audio', thump: 'audio', gnap: 'audio',
  hollowbox: 'audio', teeth: 'audio', ring: 'audio', well: 'audio', cavern: 'audio', bowl: 'audio',
  lung: 'cv', gasp: 'cv', dice: 'cv', scale: 'cv', chance: 'gate',
  clock: 'gate', spine: 'seq',
  mouth: 'bone', eye: 'bone',
};

/** The slab tint for a module family. */
export function moduleTint(type) {
  return TINTS[type] || 'bone';
}
