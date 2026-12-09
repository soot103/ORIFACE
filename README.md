# ORIFICE

A browser modular instrument built from modules. Any output jack can be patched into any input jack: audio into a gate, a gate into a pitch, an output back into its own input. There are no menus; you build each sound by patching cables between modules.

![The instrument running with a patched workspace](docs/room.png)

It needs no account and no server, and no audio leaves your machine. Patches live in `localStorage` and export as JSON.

## Contents

1. [See it](#see-it)
2. [Run it](#run-it)
3. [Build and deploy](#build-and-deploy)
4. [Patching rules](#patching-rules)
5. [Controls](#controls)
6. [Transport, CLOCK and SYNC](#transport-clock-and-sync)
7. [Modules](#modules)
8. [Cables and lights](#cables-and-lights)
9. [Patches and storage](#patches-and-storage)
10. [The SET card](#the-set-card)
11. [The dev page](#the-dev-page)
12. [Tests](#tests)
13. [Source layout](#source-layout)
14. [Adding a module](#adding-a-module)
15. [How the sound is built](#how-the-sound-is-built)
16. [Browser support and limits](#browser-support-and-limits)
17. [Archive](#archive)
18. [License](#license)

## See it

| | |
|---|---|
| ![The first screen](docs/start.png) | ![The PATCHES card](docs/patches.png) |
| The start screen. One click starts the audio, and a returning user goes straight to the workspace. | PATCHES. Load a kept patch, or import and export JSON. |
| ![The dev page](docs/dev.png) | ![The REFERENCE card](docs/reference.png) |
| The dev page at `/dev`: settings, engine switches, the patch JSON and an offline signal test. | REFERENCE (the `?` button): gestures, shortcuts and the SYNC rules in one card. |

## Run it

```sh
bun install
bun run dev
```

Vite prints a local address. Open it, then click START. Browsers keep sound off until the user clicks or presses a key. After the first visit the workspace opens straight away, and the saved patch is rebuilt as soon as the audio worklets are ready.

If you prefer npm, `npm install` and `npm run dev` do the same.

## Build and deploy

```sh
bun run build     # makes dist/
bun run preview   # serves dist/ locally
```

The build has two pages:

- `/` is the instrument (`index.html`).
- `/dev` is the dev page (`dev/index.html`).

`deploy.json` describes the deployment: a small Worker in `worker/index.js` serves `dist/` through the platform's `ASSETS` binding. The Worker also:

- sends a page request for `/dev` or `/dev/` to `/dev/index.html`, because the dev page is a separate page outside the client-side router;
- answers `/robots.txt` with `Disallow: /dev`, so search engines skip the dev page.

There are no integrations, secrets or environment variables.

## Patching rules

- Any output can go into any input. Drag from one jack to another, or click one jack and then the other. The module drawer under the workspace adds modules.
- Knobs with a magenta ring accept cables too. Drop a cable on such a knob and the signal drives that parameter on top of the knob's own value.
  - Time-based knobs (envelope stages, sequencer length, sampler window) are read at control rate.
  - Sound-shaping knobs go straight into an AudioParam.
  - Not every knob accepts a cable. THE MOUTH has no rings.
- 1.0 CV is one octave on a pitch jack. Gates fire above 0.5.
- Loops are allowed. A cable that closes a loop gets a 5 ms delay, so it self-oscillates instead of overflowing the stack.
- THE MOUTH is the only output. Nothing is heard unless it reaches a MOUTH input, and the engine mixes all MOUTH modules into one master bus.

## Controls

| Action | Result |
|---|---|
| Drag from a jack to a jack | New cable. |
| Click a jack, then another jack | Same, without dragging. |
| Drag a cable's end | Pull it off its jack; drop it on another jack to re-route. |
| Drop a cable end on empty background | The cable is removed. |
| Click a cable | Select it. |
| Scroll on a selected cable | Set its depth (0 to 2). |
| `Delete` or `Backspace` | Remove the selected cable. |
| Drag a knob up or down | Change the value. |
| `Shift` + drag a knob | Fine adjustment. |
| Double-click a knob | Reset it to the module's default. |
| Drag a SPINE bar up or down | Edit one step of the sequence. |
| `Space` | Run or stop the transport (a focused button keeps its own Space). |
| `Escape` | Close the open card, or deselect the cable. |
| RUN / STOP | Transport. `-` and `+` beside it set the tempo (BPM). |

The top bar also has:

- PATCHES: the kept patches, and import and export of a patch file.
- KEEP: save a copy of the current workspace. Up to 24 are kept, newest first.
- CLEAR: empty the workspace. A second click within the guard time confirms it. Kept patches and settings are not touched.
- SET: preferences (see [The SET card](#the-set-card)).
- `?`: the REFERENCE card.

## Transport, CLOCK and SYNC

RUN / STOP is the transport. It starts the master grid at the top-bar BPM. While it runs, the RUN block and the CLOCK module's CLK jack pulse on the beat.

CLOCK turns that grid into a patchable clock.

- RATE: `1/1`, `1/2`, `1/4`, `1/8`, `1/16` or `1/32`.
- SIG: the number of pulses in a bar (1 to 16).
- BEAT: the beat unit, `1/4`, `1/8` or `1/16`.
- SWING, WIDTH, PHASE: swing amount, pulse width and phase offset.
- Outputs
  - CLK: a gate on every pulse.
  - BAR: a gate on the downbeat.
  - RAMP: a 0 to 1 saw across one bar, so a whole cycle can drive a pitch or a filter.
- Inputs: RST resets to the downbeat. HOLD mutes the clock but keeps the grid running, so it stays in phase.

SYNC locks a module to the clock grid. The rules:

1. The SYNC switch can only be turned on when the CLOCK module's CLK output is cabled into that module's CLK input. Until then the switch is disabled. RUN does not have to be on to enable it.
2. SYNC only takes effect while RUN is on. While the transport runs, the module follows the clock. With RUN stopped, the module runs free and reads in hertz or milliseconds, even with SYNC on.
3. The switch shows when it is disabled and says why.
4. WELL has no CLK jack. Its SYNC locks the delay time to the tempo and follows RUN alone.
5. While SYNC is in effect, WELL TIME and LUNG RATE read as note divisions (for example `1/4`) instead of milliseconds or hertz.

## Modules

The instrument has nineteen modules. The drawer lists them in the order below, each chip showing a name and a short sub-label. Sound modules make or change audio, and control modules turn time, chance and notes into signals. THE MOUTH is the output.

### Time

| Module | Sub | In | Out | Controls |
|---|---|---|---|---|
| CLOCK | MASTER | RST, HOLD | CLK, BAR, RAMP | RATE, SIG, BEAT, SWING, WIDTH, PHASE |

### Sound

| Module | Sub | In | Out | Controls |
|---|---|---|---|---|
| THE WHEEZER | OSC | PCH, WRP | OUT, SQR | WAVE, PITCH, FINE, WARP |
| GNAP | BASS | PCH, TRIG, CUT, DEC, DRV | OUT | WAVE, PITCH, CUTOFF, SWEEP, DECAY, DRIVE |
| THUMP | DRUM | TRIG, PCH | OUT | PITCH, DECAY, TONE, CLICK, DRIVE |
| DUST | NOISE | RATE | OUT | COLOUR, GRAIN |
| HOLLOW BOX | FILTER | IN, CUT, RES | OUT | MODE (LP, HP, BP, NOTCH, COMB), CUTOFF, RES, COMB |
| TEETH | CRUSH | IN, RATE, DRV | OUT | BITS, RATE, DRIVE |
| RING | MULT | A, B | A\*B | BIAS, DEPTH |
| WELL | DELAY | IN, TIME, FB | OUT | TIME, FEED, TONE, MIX, SYNC |
| CAVERN | SPACE | IN, SIZE, MIX | OUT | SIZE, DAMP, MIX, HOLD (freeze) |
| BOWL | MIX | 1, 2, 3, 4 | OUT | ONE, TWO, THREE, FOUR (a level per input) |

### Control

| Module | Sub | In | Out | Controls |
|---|---|---|---|---|
| LUNG | LFO | RATE, CLK, RST | +/−, 0-1 | RATE, SHAPE, DEPTH, SYNC |
| GASP | ENV | TRIG, CLK | ENV, INV | ATTACK, DECAY, SUSTAIN, RELEASE, DIV, SYNC, LOOP |
| SPINE | SEQ | CLK, RST | CV, GATE | LENGTH, STEP values, DIVISION, SWING, SYNC |
| SCALE | QUANT | IN | OUT | ROOT, SCALE (chromatic, major, minor, pentatonic and more), OCT |
| DICE | RANDOM | CLK, RATE | OUT | MODE (STEP, DRIFT, SMOOTH), RATE, RANGE, SYNC |
| CHANCE | PROB | IN, FLIP | OUT, ALT | CHANCE |
| EYE | SCOPE | A, B | ENV | WINDOW |

### Out

| Module | Sub | In | Out | Controls |
|---|---|---|---|---|
| THE MOUTH | OUT | A, B | none | VOLUME, FACE (CALM, WIDE, TEETH, SLEEP), MUTE |

Notes:

- GNAP is a self-contained bass voice with one oscillator, one filter and one envelope. It needs only a gate cable and a pitch cable.
- SPINE sends CV and GATE for the step it is on. A ringed knob can be driven by one step, and the sequence can drive another.
- CHANCE passes or blocks each gate that arrives at IN, according to the CHANCE setting. OUT is the gate that passed, and ALT is the gate that did not. FLIP holds or flips the side a gate goes to.
- EYE draws the signal that arrives and outputs an envelope of it. It works as a scope you can patch.
- THE MOUTH has four faces. The face is a drawing and does not change the sound.

## Cables and lights

Each cable carries a light that follows the signal on it.

- Audio cables pulse with the level.
- Gate cables blink on each gate.
- CV cables glow with a steady light that follows the value.

The light colour shows the kind of signal: audio, gate or CV. The light chain is:

1. A worklet meter (`public/worklets/meter.js`) reads each output.
2. `src/fx/levels.js` smooths the value.
3. `src/ui/cables.js` draws the light on the wire.

The light fades out slowly after a loud passage (a 0.12 s release). In a hidden or background tab the browser slows the animation, so the lights can lag. This is browser throttling and does not indicate a fault.

The SET card sets the light level and speed (see [The SET card](#the-set-card)).

## Patches and storage

A patch is one JSON object:

```json
{
  "v": 1,
  "bpm": 84,
  "modules": [
    { "id": "m1", "type": "clock", "x": 24, "y": 8, "params": {}, "data": {} },
    { "id": "m2", "type": "mouth", "x": 1040, "y": 360, "params": { "volume": 0.66 }, "data": {} }
  ],
  "cables": [
    { "a": "m1", "pa": "clk", "b": "m9", "pb": "trig", "depth": 1 }
  ]
}
```

- `a`, `pa`: the source module and its output port.
- `b`, `pb`: the target module and its input port, or a knob such as `#cutoff`.
- `depth`: 0 to 2.

A patch that arrives from a file is cleaned before it is used:

- Unknown modules are dropped.
- Every parameter is clamped to the module's own range.
- Module positions are kept inside the workspace.
- Cables that name a missing module are dropped.
- The number of modules and cables is limited.

If a patch cannot be built completely, it is rejected, the previous workspace is restored and a note is shown.

Storage keys (in `localStorage`):

| Key | Contents |
|---|---|
| `orifice.body.v1` | The current workspace. Saved about 450 ms after the last change. |
| `orifice.kept.v1` | The kept patches (newest first, up to 24). |
| `orifice.seen.v1` | `1` after the first visit, so the start screen is skipped. |
| `orifice.settings.v1` | The SET preferences. |

PATCHES lists the kept patches with their module count and the time they were saved. You can load a kept patch or remove it. EXPORT JSON downloads the current workspace, and IMPORT JSON opens a patch file. Loading a patch replaces the workspace, so use KEEP first if you want to save the current one.

## The SET card

| Setting | Range | What it does |
|---|---|---|
| CABLE LIGHT | 0 to 100% | How bright the cable lights are. |
| LIGHT SPEED | 0.5X to 2X | How fast the lights follow the signal. |
| HALO | on / off | The glow around modules and jacks. |
| GLITCH | off / low / high | The screen distortion effect. |
| BACKGROUND MOTION | on / off | The slow animation of the background behind the workspace. |

RESET puts all five back to their default values. The settings are shared with the dev page, and a change on one shows on the other.

## The dev page

Open `/dev` in the address bar. There is no link to it in the instrument, and search engines are asked to skip it. The address is public on the deployed site.

![The dev page](docs/dev.png)

It has four cards, plus the instrument in a frame:

- SETTINGS: the same five preferences as the SET card. Both are built from the same list and the same builder, so they cannot drift apart.
- FEATURES: engine switches for testing:
  - AUTOSAVE DELAY (0 to 5000 ms);
  - FORCE REDUCED DRAWING, which turns reduced drawing on by hand;
  - FRAME, the frame time as this page measures it.
- PATCH: the current workspace as JSON, with SAVE COPY TO FILE and READ AGAIN.
- SIGNAL TEST: renders the workspace without speakers for 0.2 to 8 seconds and measures it. It is the same check as `ORIFICE.renderTest()` in the Console.
- INSTRUMENT: the real page in a frame, with RELOAD INSTRUMENT. If the frame shows the start screen, click it once.

The dev page has no engine code of its own. Every action goes through the `window.ORIFICE` handle of the frame.

### The `window.ORIFICE` handle

The instrument exposes a small handle in the Console:

| Member | What it does |
|---|---|
| `patch()` | The workspace as a patch object (the same JSON as EXPORT). |
| `loadPatch(patch)` | Load a patch object and report whether it loaded. |
| `transport()` | Run or stop, as the RUN button does. |
| `clear()` | Empty the workspace, as CLEAR does. |
| `renderTest(patch?, seconds?)` | Render and measure with no speakers. |
| `quality()` | The drawing quality state. |
| `flushSave()` | Write the workspace to storage now. |
| `engine`, `rack` | The engine and the rack, for inspection. |
| `panels` | The cards. |

## Tests

The tests run in the browser, against the real code. Start the dev server, then open:

- `/tests/index.html`: the audit, covering structure, parameters, signals and the UI.
- `/tests/shell.html`: the app itself, with the real `index.html` in a frame, the real buttons clicked and the real engine read back.

The page shows a pass and fail count, and keeps every result in `window.AUDIT` (`done`, `passed`, `failed`, `skipped`, `results`). The audit includes a check that every output has a cable light kind and colour, so a new module cannot be added without one.

## Source layout

```
index.html              the instrument page
dev/index.html          the dev page
worker/index.js         the Worker that serves dist/ and the dev page
public/worklets/        the audio worklets (meter, etc.)
src/
  main.js               boot: engine, rack, drawer, cards, keyboard, save
  style.css             the page, top bar, drawer, cards and modal
  styles/
    slab.css            the module panels, jacks, knobs, toggles
  palette.js            the colour tokens
  audio/
    engine.js           the graph, the master bus, patches, transport
    time.js             ticks, note lengths and their time in seconds
    sync.js             SYNC state, clock pulses, note divisions
    param.js            small node helpers and curves
    effects.js          filters, saturation and mix helpers
    measure.js          the offline render and measure
    organs/             one file per module, plus index.js and shared.js
  fx/
    levels.js           cable light levels
    signal.js           signal kinds, tones and tints per port
    ocean.js, glitch.js, dither.js, quality.js, settings.js
  ui/
    rack.js             the workspace: module panels, placement, the drawer
    cables.js           cables, jacks, drag and drop, knobs as inputs
    knob.js             knobs and toggles
    panels.js           the PATCHES, REFERENCE and SETTINGS cards
    drawer.js           the module drawer
    clear.js            the CLEAR control and its guard
    boot.js             the start screen
    whisper.js          the short messages
    scope.js, face.js   the EYE and MOUTH drawings
  patch/model.js        the patch shape, cleaning, storage and download
  dev/main.js           the dev page
tests/                  the browser tests
archive/                parts kept for later (see Archive)
docs/                   the images used in this file
```

## Adding a module

Each module is one file in `src/audio/organs/`. A definition has:

- `type`: a unique key;
- `name` and `sub`: the title shown on the module panel;
- `inputs`, `outputs`: a key and a short label for each jack;
- `params`: key, kind (`knob`, `step` or `toggle`), label, range or options, default and format;
- `build(ctx, api)`: returns the Web Audio nodes and the ports:

```js
export const myOrgan = {
  type: 'mine',
  name: 'MINE',
  sub: 'TEST',
  inputs: [{ key: 'trig', label: 'TRIG' }],
  outputs: [{ key: 'out', label: 'OUT' }],
  params: [{ key: 'level', kind: 'knob', label: 'LEVEL', min: 0, max: 1, def: 0.5, fmt: 'pct' }],
  build(ctx, api) {
    // api.inst.params holds the parameter values.
    return { inputs: { trig }, outputs: { out }, mods: {}, dispose() {} };
  },
};
```

Then:

1. Add the file to `ORGAN_LIST` in `src/audio/organs/index.js`. It appears in the drawer.
2. Give the new outputs a cable light kind and colour in `src/fx/signal.js`. The audit reports any that are missing.

## How the sound is built

- The whole graph runs in Web Audio, in this tab.
- Every MOUTH feeds one master bus, then a limiter, then the speakers.
- Audio nodes are rebuilt only when a patch loads. A knob change goes to the AudioParam directly.
- A cable can drive either a jack (an AudioNode input or a worklet message) or a knob (param or control value). Values read at control rate are safe for schedulers, and non-finite samples are stopped before they reach a module.
- A closed loop gets a 5 ms delay, which keeps feedback stable.

## Browser support and limits

- Use a recent Chrome, Firefox or Safari. Chromium browsers are the main target.
- Sound starts only after one click or key press.
- The instrument keeps to local storage. If storage is full or blocked, KEEP says so and the workspace still plays.
- Big patches and many cable lights cost frames. The instrument drops to reduced drawing by itself above about 20 ms per frame, and the dev page can force that switch.

## Archive

`archive/` holds code kept for later work and not used by the instrument:

- `archive/organs/leech.js` is the LEECH, a sampler with a microphone mode. It is not in the drawer and does not ship.
- `archive/specimens.js` holds the old specimen patches. Nothing loads them.

You can edit either file and bring it back later.

## License

MIT. See `LICENSE`.
