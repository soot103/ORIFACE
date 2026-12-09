# How to restore the previous look

This folder holds a copy of the files as they were before the visual changes
(December 9, 2026).

To put the old look back, run this from the project root:

    cp .archive/style.css   src/style.css
    cp .archive/tokens.css  src/styles/tokens.css
    cp .archive/slab.css    src/styles/slab.css
    cp .archive/glitch.css  src/styles/glitch.css
    cp .archive/rack.js     src/ui/rack.js
    cp .archive/drawer.js   src/ui/drawer.js
    cp .archive/glyph.js    src/ui/glyph.js
    cp .archive/knob.js     src/ui/knob.js
    cp .archive/cables.js   src/ui/cables.js
    cp .archive/ocean.js    src/fx/ocean.js

Then run `bun run build`.

A single file can also be restored if only one change is unwanted.

`git diff` shows every change, if you want to keep some and drop others.
