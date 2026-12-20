# High Pass

An eight-wheel expedition rover on a snowy mountain ridge, in the browser with three.js.

Drive with W/S, steer with A/D, Shift to boost, Space to brake, C to change camera, R to recover.
The suspension camera sits beside the front wheel and shows the springs working.

## What is in here

```
index.html          page shell, HUD markup, start overlay, touch controls
src/main.js         renderer, scene, loop, input, HUD wiring, post processing
src/terrain.js      height field, ridge shape, boulders, marker flags, distant range
src/rover.js        procedural rover model, wheel units, suspension visuals
src/physics.js      rigid body + eight raycast suspension units + tyre forces
src/camera.js       chase / suspension / cinematic / cockpit camera rig
src/sky.js          sky shader, sun, hemisphere and fill lights
src/fx.js           snow, wheel spray, tyre tracks
src/noise.js        value noise and fbm, no dependencies
src/utils.js        small maths helpers
src/style.css       HUD and overlay styling
vite.config.js      build config (relative base so it runs from any path)
package.json        scripts and the two runtime/build dependencies
test-*.mjs          headless checks used to verify the build (optional, need Chrome)
```

## Build

Requires Node 20 or newer.

```
npm install
npm run dev      # local dev server
npm run build    # production build into dist/
npm run preview  # serve the built output
```

`dist/` is a plain static folder. It can be served by any static host, and it works from a
subdirectory because the Vite config uses a relative base.

## How the driving works

The chassis is a rigid body with position, orientation, linear and angular velocity, and a
diagonal inertia tensor. Each of the eight wheels casts a ray down along the chassis axis,
finds the ground, and applies a spring and damper force at its mount point, plus a drive force
and a lateral friction force at the contact patch. The wheels therefore extend and compress
independently, and the chassis rolls and pitches over the terrain instead of following it.
The terrain is an analytic height function, so the physics samples it directly rather than
raycasting a mesh; the boulders are part of that same function, so what is drawn is what is
driven over.

Fixed substeps of 1/120 s keep the springs stable. The simulation is split so a slow frame
still advances the same amount of physics per unit of real time.

## Controls

| Input | Action |
| --- | --- |
| W / Up | throttle |
| S / Down | brake then reverse |
| A / D or Left / Right | steer (front axle steers, rear axle counter-steers) |
| Shift | boost |
| Space | brake |
| C or 1-4 | camera: chase, suspension, cinema, cab |
| R | recover to the ridge |
| drag | look around |
| scroll or pinch | zoom |
| P | save a photo |

On a touch device a thumbstick and boost, brake and camera buttons appear automatically.

## Verification that was done

The production build was rendered in Chrome and inspected:

- Start overlay dismisses, HUD appears.
- Throttle reaches 6.55 m/s after 3 s and the rover moves along the ridge.
- Steering reaches 0.408 rad; brake brings it to 0.18 m/s.
- All four camera modes set correctly from both the key and the buttons.
- Recover repositions the rover upright on the ridge.
- Eight suspension units report different travel at the same moment (0.72 m to 1.13 m
  against a 0.95 m rest length), which is the articulation working.
- On an emulated touch device the thumbstick produced throttle 0.69 and steer 0.59, and
  released back to zero.
- No console errors.

## Licence

MIT for this project, see LICENSE. Dependencies and their licences are listed in
THIRD-PARTY.md.
