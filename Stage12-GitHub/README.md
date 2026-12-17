# Stage 12

A browser rally game for desktop and laptop. Drive three point-to-point stages by day or night, solo or in a room with up to 12 drivers and 12 co-drivers. Private races use a shared Cloudflare room. Solo play runs entirely in your browser.

[Game direction and project context](STAGE12-CONTEXT.md) · [Live door mirrors](previews/Mirrors.png) · [Stage selector](previews/Menu.png) · [Forest run](previews/Forest.png) · [Cockpit in the rain](previews/Cockpit.png) · [Crash countdown](previews/Recovery.png) · [After respawning](previews/AfterRecovery.png) · [Private race](previews/Race.png) · [Host controls](previews/Lobby.png) · [Co-driver lobby](previews/CoDriverLobby.png) · [Passenger view](previews/CoDriver.png)

## Play on this Mac

In the VS Code terminal, open the project folder and run `npm run dev`. For private rooms, run `npm run rooms` in a second terminal. Keep the terminals open while playing. If you already have the game running, open [Stage 12 locally](http://127.0.0.1:5173/). An invitation using 127.0.0.1 only works on your own computer. Use the public Vercel address when playing over the internet.

On another machine install Node.js 22.14 or later. The tested local version is Node 22.24. In the project directory, run `npm ci` once. Run `npm run rooms` and `npm run dev` in separate terminals for local multiplayer. The Vite default port is 5173 and the room service uses 8787.

## Put it online

You need one Cloudflare account for the rooms and one Vercel project for the game. Your friends can play without signing up.

1. Open a terminal in the extracted Stage12 folder. Run the following commands. On this Mac, run `export PATH="$HOME/.local/stage12-node/bin:$PATH"` first if npm is unavailable.

   ```sh
   npm ci
   npx wrangler login
   npm run deploy:rooms
   ```

   Sign in to Cloudflare in the browser. Set up a workers.dev subdomain if prompted. Save the Worker address that Wrangler prints. Opening its `/health` path in a browser should show “Stage 12 rooms online”.

2. Put the project source in a Git repository. Import that repository at [Vercel New Project](https://vercel.com/new). Select the folder containing `package.json` and `vercel.json` as the project root. In the Stage12 repository this is **Stage12-GitHub**. Select **Vite**, use **npm run build** and publish **dist**.
3. In Vercel's build environment set `VITE_ROOMS_URL` to your Worker base address, such as `https://stage12-rooms.YOUR-SUBDOMAIN.workers.dev`. Do not append /health or /room. This address is public. Keep all account credentials outside the project. Vite reads the address at build time, so redeploy after changing it.
4. Deploy. Open the production URL, choose **Multiplayer → Create room**, and copy the invite. Another player can use the link or enter the six-character code. Drivers join before the start. Co-drivers can also join during the countdown or on a live stage. Use an incognito window to verify that the production site opens for friends without a Vercel login.
5. Optional after testing, set the Worker variable `ALLOWED_ORIGIN` to the exact HTTPS origin of your game, with no trailing slash. This restricts connections from other browser origins and will also exclude preview URLs. Leave it unset for localhost tests.

When uploading a cumulative update, merge the enclosed **Stage12-GitHub** folder into the repository root. Check that the resulting path is `Stage12-GitHub/src/impact.ts`. The Vercel build will ignore anything placed in a separate update directory.

Keep the browser and Worker revisions matched. Redeploy both after physics or protocol changes. Check [Cloudflare's Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/pricing/) before long sessions. A full room sends up to 240 input messages per second. Free-tier capacity is shared across rooms. No paid services are enabled by the code.

## Racing and riding along

Open **Multiplayer**, create a room and choose **Driver link** or **Co-driver link**. A co-driver link selects the passenger seat and the driver who sent the link. Guests can confirm their name and click **Join room**. You can start with two people as long as at least one is driving. The host can ride along, too.

- **Player collisions** defaults to on for Live Race. Switch it off to pass through other cars. Grid positions, the finish order, scenery impacts, damage and recovery penalties stay in effect. Time Attack always uses ghosts.
- **Camera lock** defaults to Free choice. The host can pick **Cockpit only** or **Chase only** in either mode before starting. The lock applies to drivers and spectators for the round. Both options leave your solo camera choice intact.
- **Join as → Co-driver · Spectate** lets you follow a car even on a full grid. If you try joining as a driver after the start, the game keeps your code and suggests the co-driver seat when available. You can also change **Your seat** in the lobby and choose a driver under **Ride with**. Co-drivers get a live view, engine audio, stage times and pace notes. They have no car, driving controls or leaderboard entry. Use a separate voice call if you want to read the notes to a friend.
- Switch cars with **← / →**, **A / D**, the controller D-pad or the on-screen arrows. In unlocked rooms press **C**, **Y** or the camera button to switch between the passenger seat and chase view. A cockpit lock puts co-drivers in the passenger seat. A chase lock keeps them behind the car.
- Live playback follows the timing of incoming car updates. When an active passenger feed stops for more than 2.2 seconds, the game tries to rejoin the room as a co-driver. You can also choose **Escape → Reconnect feed**. Rejoining creates a new spectator connection. If the host was a passenger, host controls can transfer to another person.
- After you finish a Live Race you can follow the drivers still on stage. When a driver leaves, the view moves to a remaining driver. If every driver leaves, the room returns to the lobby. In Time Attack you can stay with a driver through retries.

## Conditions and route choice

Select **Conditions** beside Day and Night for a solo stage. In multiplayer, the host sets the same three sliders in the lobby before starting a round. All drivers see the selected values. A rematch returns the group to the lobby.

| Setting | Range | Effect |
| --- | --- | --- |
| Rain | 0–100% | Less traction, longer braking, reduced visibility, tyre spray and automatic cockpit wipers. The city tunnel provides shelter. |
| Tyre grip | 70–120% | Scales the traction available to each wheel after surface and rain effects. |
| Damage | 50–150% | Scales impact damage to panels, lights, engine, tyres and suspension. Very hard crashes trigger a checkpoint respawn even at the lowest setting. |

The defaults are dry weather, 100% grip and 100% damage. Try **Blackwood Pass** in the dry first. Brake early for the narrow rutted sections. **Midnight District** has faster tarmac and a tunnel. **Pacific Run** changes from tarmac to sand twice. The roads have crowned straights, off-camber corners, short wider passing sections and tight hairpins.

## Driving

| Action | Keyboard | Standard controller |
| --- | --- | --- |
| Throttle | W or ↑ | Right trigger |
| Brake, then reverse | S or ↓ | Left trigger |
| Steer | A / D or ← / → | Left stick |
| Handbrake | Space | A |
| Shift up or down | E / Q | RB / LB |
| Chase view or cockpit | C | Y |
| Restart run or recover in live race | R | X |
| Lights | L | D-pad up |
| Menu | Escape | Start |

Manual is the default. The clutch engages automatically in both modes. Use first to launch. A high gear gives you less torque at the wheels. A downshift that would over-rev the engine is blocked. Shift near the red zone or enable **Automatic gearbox** in Settings. Keyboard controls are remappable. WASD and arrows work together even with saved arrow bindings. An explicit binding of a letter to a different action takes priority. Use **Settings → Reset keys** to restore only the keyboard bindings. Settings also include controller dead zone, vibration, co-driver voice and the personal ghost. Voice and vibration depend on your browser and device.

Start braking on the straight. If the tyres lock, ease the brake and let the wheels roll before you turn in. On a keyboard, use shorter taps as you approach the corner. The handbrake disconnects the rear drive and locks the rear wheels. Release it as the car rotates. On loose ground, ease the throttle if the wheels spin. Back off before a crest and get the car pointed toward the landing. A large jump can damage the suspension, especially if one wheel lands first.

- **Solo** lets you chase gold, silver and bronze times. Each stage, day or night, and combination of conditions has its own personal best and ghost in this browser’s IndexedDB. Records from older courses and physics versions stay saved under their original keys. Your first run on the new physics starts a fresh comparison. Clearing site data erases them.
- **Live Race** starts two abreast. Only the first few metres have extra grid space. With collisions on, the server resolves contact and damage. Opponents can block a line or push a car off course. Brake before a tight bend, drive around a mistake or leave room to get alongside. Press R or X for an immediate on-road recovery with a five-second penalty. After finishing you can watch the remaining drivers until results. The race closes 90 seconds after the first finish or after six minutes.
- **Time Attack** gives the room twelve minutes for unlimited retries. Rivals are ghosts. Only complete runs before the session ends count. The room keeps your quickest run, and personal bests persist locally.
- Turn grades run from **1** for the tightest turns to **6** for the fastest. Distances are metres. Amber side arrows mean another car is alongside. The split gates must be crossed in order. The wrong-way warning leaves you in control.
- Use **Garage** to change your name, race number and paint. Drag the scenery beside the garage panel to orbit the car. Duplicate numbers are reassigned for that room.

An online menu never freezes the other drivers. Disconnecting removes you from the current run. A departing host hands control to another player. A room ends when everyone leaves. Rooms are for groups of friends and have no account service or persistent online ranking.

## Crashes and recovery

Light taps show **Contact** and sliding contact shows **Scrape**. Harder impacts deform the panels where the car hit. Signs of damage include exposed primer, cracked glazing, a folded mirror and a bent wheel. Contact with wood can throw splinters. Scraping a wall or hitting metal can throw sparks.

- **Critical damage or overheating** shows the wreck for two seconds while the clock runs. A repaired car respawns at the last split you crossed, or at the start if you have not reached a split. Your elapsed time and existing penalties stay intact. You lose the distance back to the checkpoint without an extra time penalty.
- **Spinning or facing backwards** never resets the car on its own. If you leave the run-off area or miss a split, a four-second countdown gives you time to get back. Returning to the course in time cancels recovery. Otherwise you return to the road with existing damage and a five-second penalty.
- **With collisions on**, a respawning or recovered car passes through other cars for three seconds and until it has space. Collision damage alone cannot eliminate you. The session deadline still applies.

In the [crash test](previews/Recovery.png) the driver already had a five-second penalty. The [onboard view](previews/AfterRecovery.png) shows the same penalty after the repaired car pulls away. The [two-car test](previews/Impact.png) shows a separate offset impact.

## Technical notes

The game uses Three.js, Rapier and Web Audio. The car is an original procedural mesh with separate wheels, brake lamps, suspension and cockpit. The terrain and four tire contacts use the same height field. Rapier handles planar impacts. The chassis advances at 60 Hz. The drivetrain solves five smaller steps per tick. A turbo torque curve, flywheel inertia, automatic clutch, six gear ratios and three limited-slip couplings drive four independently rotating wheels. The brake torque and tyre forces also change each wheel’s speed. Each contact has a shared grip limit for braking, driving and cornering. Grip falls as a tyre slides.

Four damped springs use the road under the tyres to calculate support, pitch, roll and weight transfer. Each wheel loses traction when unloaded. The severity of a hard landing depends on the closing speed relative to the slope and the room damage setting. The engine and tyre sounds use the same recordings and mix as the audio release. You may hear changes in revs and slip as the car responds differently.

The drivetrain and tyre parameters are tuned for this fictional car. They have not been calibrated against instrumented runs in a real vehicle. The six impact zones deform the mesh at the point of contact. Damage can buckle the bonnet, break glass, bend wheels, puncture tyres or trigger a checkpoint respawn. This is a simplified model of deformation. Full soft-body dynamics and rollovers are outside the simulation.

### Multiplayer performance

Start with **Balanced**. Balanced and Performance start in WebGL 2 to reduce CPU work when several opponents are visible. Performance also lowers the resolution and disables dynamic sunlight shadows. Ultra increases draw distance and resolution, enables night shadows and uses WebGPU bloom on supported devices. The renderer is chosen when you open the game. If you switch to Ultra from Balanced, reopen the page to activate bloom. For comparisons you can force a renderer with `?webgl` or `?webgpu`.

**Adaptive resolution in multiplayer** is on by default. During a race, the game reduces the 3D resolution in two steps if the frame rate stays under 48 FPS. It restores resolution after sustained smooth play. The HUD stays sharp. Turn this off in Settings if you prefer a fixed resolution. Your graphics settings apply only to your browser.

The chase camera follows the road grade and car heading independently of the suspension. Solo play interpolates movement between physics ticks, including on high-refresh displays.

The room simulates all contacts and decides times, damage and results. Each browser predicts nearby collisions and smooths small position corrections between room updates. Distant opponents still receive position and damage updates. Respawns and major impacts take effect immediately. **This update requires matching game and room code.** Once the Vercel build is ready, run `npm run deploy:rooms -- --keep-vars` from the matching source folder and refresh each player's game. The updated Worker returns `X-Stage12-Physics: 5` on `/health`. Players with an older client will see an update message. Solo play works independently of the Worker.

### Lighting and sound

Blender Cycles baked the roadside ambient light and tree textures. The car uses six stage-specific reflection maps. The two door mirrors and centre mirror show live traffic from separate cameras in driver and passenger views. They update in turn. Performance and crowded Balanced races skip some mirror frames. Grass blades, small gravel and low ferns only render in the main view. If the graphics driver rejects a mirror pass, the side mirrors use the stage reflection map. Runtime headlights, lighting and shadows use rasterization. The engine blends recordings of exhaust pulses with an under-bonnet recording. Pitch follows the simulation's RPM. Load, gear changes, throttle lift, road surface, tyre slip and impacts affect the mix. Co-drivers hear the selected car and the six closest rivals are prioritised on a busy grid.

Open **Settings → Audio** before starting or press **Esc → Settings** during a race. The preferences are saved per browser.

- **Master volume** controls the mix. **Engine volume** adjusts your car and the other engines.
- **Ambient sounds** switches off the field recordings of city traffic, birds, insects, surf and rain on the car. The separate volume slider remembers your setting. Tyre and wind noise from driving remain audible.
- **Sound tracing** samples both sides of the car with six rays and tests the path to each nearby engine. Walls, buildings and rocks affect the direction, delay and strength of the reflections. Tunnels have a stronger stereo tail. The traced paths are horizontal and the late reverberation is simulated. You can disable tracing while keeping stereo positioning.
- **Co-driver calls** uses the browser's speech synthesiser. Muting master volume also silences calls.

Audio is served with the game. Only the current stage and weather recordings load, and the sound system uses existing multiplayer data.

## Rebuilding optional assets

The optional `python3 tools/audio.py` script rebuilds the game audio from the [CC0 recordings](public/credits/assets.txt). It uses curl, NumPy, SciPy, SoundFile and imageio-ffmpeg. Downloaded sources stay in the ignored .artifacts directory. The output in src/audio is ready to deploy.

All runtime assets are included. Vercel builds and normal play require no Blender installation. The five original rock meshes are in [tools/stones.blend](tools/stones.blend). To rebuild the meshes and their ambient shading on this Mac, run the following in the project directory.

```sh
export PATH="$HOME/Applications/Blender.app/Contents/MacOS:$PATH"
Blender --background --factory-startup --python-exit-code 1 --python tools/rock_bake.py
Blender --background --factory-startup --python-exit-code 1 --python tools/mirror_bake.py
```

The rock script saves `src/stone.json` and a Blender scene in `.artifacts/stones.blend`. The mirror script saves the housing, mount and glass at both detail levels in `src/mirror.json`. The rest of the car and cockpit are built in TypeScript.

With Python 3, Pillow, curl and Blender 5 installed, run `python3 tools/assets.py`, then `sh tools/run-bake.sh` with the Blender executable on PATH. That downloads about 1 GB of CC0 source data into the ignored .assets folder. See [credits](public/credits/assets.txt).

## Checks

Run `npm test`, `npm run build` and `npm run check:rooms` for the physics, room logic, frontend build and Worker packaging. The Worker check is a dry run.

The contact tests run 180 approaches to real bridge and tunnel segments. They also check light taps, sustained contact, scraped paint, front and rear impacts, buildings, trees, rock cuts, checkpoint recovery and multiplayer packet compatibility.

The handling tests in `npm test` include a flat tarmac pad with standing starts in each gear, wet and dry braking, rear wheel lock, split wheel speeds through a turn, replaying a network snapshot, suspension settling, controlled drops and a jump on Blackwood Pass. These results measure the game under repeatable conditions.

For browser tests install the headless Chromium package with `npx playwright-core install chromium --only-shell`. Start both local services as described above. The tests use the Mac’s Metal backend. Run the rendering commands separately so screenshot generation cannot reload another test page.

- `npm run test:rooms` checks 2, 6 and 12 drivers, up to 12 simultaneous co-drivers, capacity limits, live joins, host permissions and shared settings.
- `npm run test:online` drives two browser sessions in one private race.
- `npm run test:copilot` checks driver selection, both camera locks, contact settings, live joins, switching drivers and watching a retry in three browser sessions.
- `npm run test:browser` checks menus, stages, cockpit, WASD with saved arrow bindings, key reset, arrows, Ultra rain and resetting conditions. Set `GPU=1` to exercise WebGPU when available.
- `npm run test:timing` checks mixed keyboard and simulated controller input, runs simulated drives and reloads six ghost recordings in a temporary browser profile.
- `npm run test:stream` uses two browser sessions to check a co-driver invite, an interrupted feed, automatic and manual reconnection, a mirror rendering error and a dropped animation frame. The test intentionally raises a simulated exception.
- `npm run test:audio` checks saved mix settings, actual Web Audio output, muting, rain, each stage, directional reflections and the maximum number of traced competitors.
- `npm run test:chase` measures how far the centre of the car moves on screen in a 120 Hz camera simulation with uneven ticks, rough gravel and off-road driving.
- `npm run test:performance` measures a joining driver in a local 12-car race at 1920 × 1080. One Chromium session renders the race while the other drivers send throttle inputs over WebSockets. Set `DRIVERS=4` for a smaller grid, `HOST_DRIVER=1` to drive from the host seat, or `DELAY=120 SLOW_CPU=3` to add round-trip delay, jitter and CPU throttling. Use `IMPACT=1` to measure the pileup at the first turn or `COCKPIT=1` to include all three live mirrors. The straight-line camera and car errors measure the 95th percentile speed difference in m/s. Results depend on hardware, browser, driver position and collision timing.
- `npm run test:render -- --gpu` measures frame pacing at 1920 × 1080 in staged views including a twelve-car grid with rain. This measures rendering with stationary cars. Real races also involve physics, network timing and browser overhead.
- `node tests/recovery.mjs` runs an impact in Ultra and verifies the return to checkpoint three in cockpit view.
- `node tests/mirrors.mjs` swaps two differently painted cars behind the player and checks both mirrors from both seats. Add `--gpu` for WebGPU.
- `node tests/inspection.mjs --gpu` captures lighting, rain, the cockpit and crash deformation. The impact preview uses a controlled two-car collision.
- `node tools/probes.mjs` rebuilds the six day and night reflection maps from the course meshes.
- `node tests/render.mjs` regenerates the three selection thumbnails from the game and saves six views in .artifacts.
