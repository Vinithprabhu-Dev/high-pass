# Third-party notices

This project depends on two packages at build time, and ships their code inside the
production bundle. Both are permissively licensed and both require their copyright notice
to travel with the code.

## three.js

- Version: 0.187.0
- Licence: MIT
- Copyright: 2010-2026 three.js authors
- Source: https://github.com/mrdoob/three.js
- Used for: rendering, geometry, the post-processing passes, and the addons utility used to
  merge static geometry.

## Vite

- Version: 8.4.4
- Licence: MIT
- Copyright: Vite contributors (Evan You and the Vite team)
- Source: https://github.com/vitejs/vite
- Used for: the development server and the production build. Not shipped in the bundle.

## Development only

`puppeteer-core` is used by the optional test scripts to drive a locally installed Chrome.
It is not part of the site and is not required to build or run it.

## Notes

All vehicle, terrain, sky, HUD and camera code in `src/` was written for this project. No
third-party art, models, textures or audio are included: the rover is built from primitives
in `src/rover.js`, and the terrain, snow and tracks are generated at runtime.

The MIT text for each dependency is available in its package directory under
`node_modules/<package>/LICENSE` after `npm install`, and at the source links above.
