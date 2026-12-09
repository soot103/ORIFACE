// Shared bits for the organs. Nothing here makes sound on its own.

import { noiseArray } from '../param.js';

const caches = new WeakMap();

/** A two second loop of coloured noise, cached per context. */
export function noiseBuffer(ctx, kind) {
  let per = caches.get(ctx);
  if (!per) {
    per = {};
    caches.set(ctx, per);
  }
  if (!per[kind]) {
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    buf.copyToChannel(noiseArray(len, kind), 0);
    per[kind] = buf;
  }
  return per[kind];
}

export function loopSource(ctx, buffer) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  src.start();
  return src;
}



