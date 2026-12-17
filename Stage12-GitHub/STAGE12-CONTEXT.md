# Stage 12 · Game direction and project notes

## What the game should feel like

Stage 12 is an original 3D rally game for a short solo run or a private race with friends. Opening a link should be enough to play. The priority is a responsive car, a road you can read at speed, and a fair fight for space. The target is smooth 60 FPS on an M4 laptop in Chrome on Balanced, with extra lighting detail on Ultra.

**Art direction.** Use #DRIVE Rally as a reference for warm light, atmospheric depth, strong silhouettes and a clear chase view. Keep the R4 EVO, liveries, tracks, buildings and interface original. Ground the stylized look in real proportions, believable tyre contact, working suspension and gradual distance fog. Grass should grow out of the terrain. Buildings need closed walls, roofs and foundations. Avoid repetitive barriers, billboards, floating props and crowds.

**Driving.** One detailed AWD car, six gears, selectable paint and race number. Reward braking before a corner, managing grip and countersteering on loose surfaces. Keep real steering mistakes recoverable. Facing backwards alone never resets the car. Use narrow roads with deliberate passing opportunities, a mix of smooth and broken surfaces, changing camber, crests and tight bends. A pass should depend on timing or a rival's mistake.

**In the car.** Keep chase and cockpit views, corner direction, severity, distance and optional spoken calls. Preserve the analogue dials, walnut dash, roll cage, route notes and working mirrors. A co-driver should be able to watch from the passenger seat or chase view within the host's camera rules. Preserve the approved engine sound and independent ambience controls.

## Race rules to preserve

- Midnight District is city tarmac, Blackwood Pass is forest gravel, and Pacific Run mixes coast road and sand. All are point-to-point stages with day and night options and a target length of two to four minutes.
- Solo uses medal times and a personal ghost. Personal bests and replays live in this browser's IndexedDB. There are no AI cars.
- Live Race has up to 12 drivers with optional player contact. Time Attack uses ghosts, retries and a shared leaderboard. Up to 12 additional co-drivers can watch. Hosts control rain, grip, damage, car contact and camera locks.
- A scrape should scuff the correct side. A hard hit can fold panels and mirrors, crack glass, bend a wheel or damage the engine. Critical damage gives a two-second wreck view and a repaired checkpoint respawn. Keep the race clock and penalties. Manual recovery in Live Race costs five seconds.

## Where things live

| Files | Purpose |
| --- | --- |
| `src/course.ts`, `land.ts`, `scenery.ts`, `coastal.ts` | Shared terrain, sightlines, object placement and surfaces. Keep visible walls and physical colliders aligned at every quality level. |
| `src/sim.ts`, `vehicle.ts`, `powertrain.ts`, `impact.ts` | Browser and room physics, four tyre contacts, suspension, drivetrain, impact location and severity. Rapier resolves planar contact. Deformation is a six-zone approximation. |
| `src/car.ts`, `mirrors.ts`, `damage.ts`, `impactFX.ts`, `view.ts` | Body, cockpit, mirror feeds, panel deformation, fragments and camera. Only one mirror pass runs per frame. Preserve the main canvas if a pass fails. |
| `src/input.ts`, `main.ts`, `hud.ts` | Keyboard, controller, bindings, menus, race loop and pace notes. Check WASD and arrows with previously saved settings. |
| `src/sound.ts`, `src/audio/` | Web Audio, recorded engine layers, ambient beds, rival sounds and reflection rays. |
| `server/room.ts`, `src/wire.ts`, `motion.ts`, `spectator.ts` | Authoritative Cloudflare room, state packets, prediction and co-driver playback. Keep the browser and Worker on the same room version. |

## Working on it

Use the VS Code integrated terminal. On this Mac the working folder is `~/Desktop/Code/Stage12`. If npm is missing, run `export PATH="$HOME/.local/stage12-node/bin:$PATH"`. Start `npm run dev` and `npm run rooms` in separate terminals. Open [the local game](http://127.0.0.1:5173/). Use `npm ci` once for a clean checkout.

Blender 5 generates baked lighting, rocks and the two detail levels of the mirror model. Run `"$HOME/Applications/Blender.app/Contents/MacOS/Blender" -b --factory-startup --python-exit-code 1 -P tools/mirror_bake.py` from the project folder after changing the mirror shape. Ship `src/mirror.json` with the script. Players and Vercel use the baked assets directly.

Before packaging, run `npm test`, `npm run build` and `npm run check:rooms`. Check a joining driver, a co-driver, both graphics backends, a side scrape, a wall hit and checkpoint recovery. The [README](README.md) lists the browser tests.

Vercel builds the repository's **Stage12-GitHub** folder. Merge updates into that exact folder. An extra outer update folder leaves the live game unchanged. Keep the public Worker base URL in `VITE_ROOMS_URL`. After a network or physics update, deploy the matching Cloudflare Worker with `npm run deploy:rooms -- --keep-vars` and refresh the clients. This release uses room version 5 and keeps the physics-release ghost keys at version 4.
