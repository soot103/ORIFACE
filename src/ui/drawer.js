// Specimen tags: solid bone rectangles with a punched hole. No rotation.

import { ORGAN_LIST } from '../audio/organs/index.js';
import { drawGlyph } from './glyph.js';
import { moduleTint } from '../fx/signal.js';

export function createDrawer({ onPick }) {
  const el = document.getElementById('drawer');
  const list = el.querySelector('.drawer-list');
  const chips = new Map();

  for (const def of ORGAN_LIST) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.type = 'button';
    b.dataset.type = def.type;
    b.dataset.tint = moduleTint(def.type);

    const punch = document.createElement('span');
    punch.className = 'chip-punch';
    punch.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    text.className = 'chip-text';
    const name = document.createElement('span');
    name.className = 'chip-name';
    name.textContent = def.name;
    const sub = document.createElement('span');
    sub.className = 'chip-sub';
    sub.textContent = def.sub;
    text.append(name, sub);

    const glyph = document.createElement('canvas');
    glyph.className = 'chip-glyph';
    glyph.width = 40;
    glyph.height = 20;
    glyph.setAttribute('aria-hidden', 'true');

    b.append(punch, text, glyph);
    b.addEventListener('click', () => onPick(def.type));
    b.addEventListener('pointerenter', () => {
      if (b.dataset.drawn === '1') return;
      b.dataset.drawn = '1';
      try {
        drawGlyph(glyph.getContext('2d'), def.type, glyph.width, glyph.height, 0.65, 0.7);
      } catch (err) {
        console.error(err);
      }
    });
    list.appendChild(b);
    chips.set(def.type, b);
  }

  return {
    el,
    list,
  };
}
