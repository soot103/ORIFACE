// Musical time, shared by the transport and every organ that follows it.

/** Ticks per quarter note. The grid everything else is measured in. */
export const PPQN = 24;

/** Sixteen steps per quarter note: six ticks each, exactly. */
export const TICKS_PER_16TH = PPQN / 4;

/** Seconds in one quarter note. */
export const quarterSeconds = (bpm) => 60 / Math.max(20, bpm);

/** Seconds in one tick of the transport grid. */
export const tickSeconds = (bpm) => quarterSeconds(bpm) / PPQN;

/** A note value ("1/8", "1/16") as ticks. A whole note is four quarters. */
export function noteTicks(label) {
  const [num, den] = String(label).split('/').map(Number);
  if (!num || !den) return TICKS_PER_16TH;
  return Math.max(1, Math.round(PPQN * 4 * (num / den)));
}
