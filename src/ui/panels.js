// Saving, loading, exporting, and the reference card. Functional text only.

import { loadKept, saveKept, download, readPatchFile } from '../patch/model.js';
import { FIELDS, getSettings, setSetting, resetSettings } from '../fx/settings.js';
import { buildSettingsRows } from './settingsForm.js';

/** One load path for patch files and kept patches, made by main.js once the rack exists. */
let loadPatch = () => Promise.resolve(false);

export function useLoadPatch(fn) {
  if (typeof fn === 'function') loadPatch = fn;
}

export function createPanels({ engine, rack, whisper }) {
  const modal = document.getElementById('modal');
  const card = modal.querySelector('.modal-card');
  const titleEl = modal.querySelector('.modal-title');
  const bodyEl = modal.querySelector('.modal-body');
  let opener = null;
  let hideTimer = 0;

  function open(title, build) {
    clearTimeout(hideTimer);
    titleEl.textContent = title;
    bodyEl.replaceChildren();
    build(bodyEl);
    modal.hidden = false;
    requestAnimationFrame(() => modal.classList.add('on'));
    opener = document.activeElement;
    const first = card.querySelector('button');
    if (first) first.focus();
  }

  function close() {
    modal.classList.remove('on');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { modal.hidden = true; }, 220);
    if (opener && opener.focus) opener.focus();
  }

  modal.querySelector('.modal-close').addEventListener('click', close);

  modal.addEventListener('pointerdown', (e) => {
    if (e.target === modal) close();
  });

  // The load itself lives in main.js, so the dev page and this card share one
  // path; the card only closes when the patch arrives.
  async function pick(patch, from) {
    if (await loadPatch(patch, from)) close();
  }

  function row({ name, line, onPick, onDrop }) {
    const el = document.createElement('div');
    el.className = 'spec-row';
    const pick = document.createElement('button');
    pick.className = 'spec-pick';
    pick.type = 'button';
    const nm = document.createElement('span');
    nm.className = 'spec-name';
    nm.textContent = name;
    const ln = document.createElement('span');
    ln.className = 'spec-line';
    ln.textContent = line;
    pick.append(nm, ln);
    pick.addEventListener('click', onPick);
    el.appendChild(pick);
    if (onDrop) {
      const del = document.createElement('button');
      del.className = 'spec-drop';
      del.type = 'button';
      del.textContent = '×';
      del.title = 'REMOVE';
      del.setAttribute('aria-label', `remove ${name}`);
      del.addEventListener('click', onDrop);
      el.appendChild(del);
    }
    return el;
  }

  function specimens() {
    open('PATCHES', (body) => {
      const note = document.createElement('p');
      note.className = 'modal-note';
      note.textContent = 'Loading a patch replaces the room. Save your patch first with KEEP.';
      body.appendChild(note);

      const kept = loadKept();
      if (!kept.length) {
        const none = document.createElement('p');
        none.className = 'modal-note';
        none.textContent = 'No kept patches. Press KEEP to save this room.';
        body.appendChild(none);
      }
      if (kept.length) {
        const h = document.createElement('h3');
        h.className = 'modal-sub';
        h.textContent = 'KEPT PATCHES';
        body.appendChild(h);
        const klist = document.createElement('div');
        klist.className = 'spec-list';
        for (const k of kept) {
          klist.appendChild(row({
            name: k.name,
            line: `${(k.patch.modules || []).length} ORGANS · ${new Date(k.at || Date.now()).toLocaleString()}`,
            onPick: () => pick(k.patch, 'that patch'),
            onDrop: () => {
              const next = loadKept().filter((x) => x.at !== k.at || x.name !== k.name);
              saveKept(next);
              specimens();
            },
          }));
        }
        body.appendChild(klist);
      }

      const foot = document.createElement('div');
      foot.className = 'modal-foot';

      const out = document.createElement('button');
      out.className = 'tbtn';
      out.type = 'button';
      out.textContent = 'EXPORT JSON';
      out.addEventListener('click', () => download(engine.serialize()));

      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'application/json,.json';
      inp.hidden = true;
      inp.addEventListener('change', async () => {
        const file = inp.files && inp.files[0];
        if (!file) return;
        try {
          const patch = await readPatchFile(file);
          if (!patch || !patch.modules.length) throw new Error('no organs in there');
          pick(patch, 'that patch file');
        } catch (err) {
          console.error(err);
          whisper('Could not read that patch file.');
        }
      });

      const swallow = document.createElement('button');
      swallow.className = 'tbtn';
      swallow.type = 'button';
      swallow.textContent = 'IMPORT JSON';
      swallow.addEventListener('click', () => inp.click());

      foot.append(out, swallow, inp);
      body.appendChild(foot);
    });
  }

  function help() {
    open('REFERENCE', (body) => {
      const p = (text) => {
        const el = document.createElement('p');
        el.className = 'modal-note';
        el.textContent = text;
        body.appendChild(el);
      };
      p('Drag from one hole to another, or click one hole and then another. Any output can be patched into any input.');
      p('A cable drives a knob when it is dropped on a knob with a modulation ring. 1.0 CV is one octave; gates fire above 0.5.');
      p('Click a cable to select it; scroll to set its depth; Delete removes it. RUN starts the transport, and the CLOCK organ turns the tempo into a patchable grid.');
      p('SYNC can be switched on once the CLOCK organ is patched into CLK. The organ follows the clock only while RUN goes; with RUN stopped it runs free, even with SYNC on. WELL has no CLK hole: its SYNC needs RUN alone. While SYNC follows the clock, WELL TIME and LUNG RATE read as note divisions.');
      p('Everything runs in this tab. Patches are stored in local storage and export as JSON.');

      const keys = document.createElement('div');
      keys.className = 'keylist';
      const pairs = [
        ['SPACE', 'RUN / STOP'],
        ['DEL', 'REMOVE SELECTED CABLE'],
        ['ESC', 'DESELECT / CLOSE'],
        ['SHIFT + DRAG', 'FINE KNOB'],
        ['DOUBLE CLICK', 'RESET KNOB'],
      ];
      for (const [key, text] of pairs) {
        const a = document.createElement('span');
        a.textContent = key;
        const b = document.createElement('span');
        b.textContent = text;
        keys.append(a, b);
      }
      body.appendChild(keys);

      const foot = document.createElement('div');
      foot.className = 'modal-foot';
      const set = document.createElement('button');
      set.className = 'tbtn';
      set.type = 'button';
      set.textContent = 'SETTINGS';
      set.addEventListener('click', settings);
      foot.appendChild(set);
      body.appendChild(foot);
    });
  }

  function settings() {
    open('SETTINGS', (body) => {
      const rows = buildSettingsRows(FIELDS, getSettings(), (key, v) => setSetting(key, v));
      body.appendChild(rows.list);

      const foot = document.createElement('div');
      foot.className = 'modal-foot';
      const reset = document.createElement('button');
      reset.className = 'tbtn';
      reset.type = 'button';
      reset.textContent = 'RESET';
      reset.addEventListener('click', () => {
        resetSettings();
        settings();
      });
      foot.appendChild(reset);
      body.appendChild(foot);
    });
  }

  return { patches: specimens, help, settings, close, isOpen: () => !modal.hidden };
}
