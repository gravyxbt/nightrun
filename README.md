# NIGHTRUN

**[Play in your browser](https://nightrun-shinsei.vercel.app/)** · [Download the offline game](https://github.com/gravyxbt/nightrun/releases/latest/download/NIGHTRUN.html) · [Controls](#play) · [Build from source](#develop)

[![The Kairi R on the neon-lit streets of Shinsei City](assets/nightrun.jpg)](https://nightrun-shinsei.vercel.app/)

Drive the Kairi R through Shinsei City, a fictional Japanese waterfront city. Take a night cruise, link slides through intersections, or race two ghost opponents on three courses. Look for the red Akane GT and blue Hayate RX on the starting grid. The island has 40.25 km of connected roads, including a fast coastal loop. The illuminated suspension bridges are offshore scenery.

| Bayshore Expressway | Shinsei District | Kairi R in Crimson |
| --- | --- | --- |
| [![Suspension bridge over the bay at twilight](assets/screenshots/bridge.jpg)](assets/screenshots/bridge.jpg) | [![Drifting through a wet intersection](assets/screenshots/drift.jpg)](assets/screenshots/drift.jpg) | [![Crimson paint in the garage](assets/screenshots/front.jpg)](assets/screenshots/front.jpg) |

## Play

Open [NIGHTRUN](https://nightrun-shinsei.vercel.app/) in a WebGL 2 browser. No account is required. Each browser saves its own progress.

To play offline, download **[NIGHTRUN.html](https://github.com/gravyxbt/nightrun/releases/latest/download/NIGHTRUN.html)** from [GitHub Releases](https://github.com/gravyxbt/nightrun/releases/latest) and open it in your browser. The one file includes the game, models, fonts and artwork.

The game opens in free roam. Press **W** to start driving. The pink flag straight ahead marks Tower Rush. Press **E** near a flag to line up, or press **M** and choose any event. The map lets you start immediately or find a route to the starting line. The normal traffic clears during races.

| Action | Keyboard | Standard gamepad |
| --- | --- | --- |
| Accelerate | W or ↑ | Right trigger |
| Brake, then reverse | S or ↓ | Left trigger |
| Steer | A / D or ← / → | Left stick |
| Handbrake | Space | B |
| Nitro | Shift | A |
| Camera | C | Y |
| Look back | Hold Q | |
| Reset to road or checkpoint | R | X |
| City map | M | D-pad up |
| Join a nearby race | E | Left bumper |
| Paint | G | |
| Controls | H | |
| Sound | V | |
| Pause | Esc or P | Start |

Drag across the scene to look around the car, including in the garage. In menus, use the D-pad to select, A to confirm, or B to return. Press X on the map to set or clear a route. On touchscreens, use the steering arrows and pedals together. Tap the minimap for races, or pause to change paint, reset, or switch speed units.

In races, brake when the guidance arrows turn red. Once they turn blue, coast until “Now” and steer into the corner. Look for the same warning on fast waterfront curves.

Use short steering taps to change lanes at speed. You can keep steering under heavy braking. If you hit a wall or a stopped car head-on, hold the brake to back away, or steer and accelerate to pull the nose around. Centre the wheel as the nose clears to help the car straighten. Resetting to the road or a checkpoint keeps any pedals you're holding down.

Nitro also holds the throttle open. On a phone you can slide straight from gas to nitro with one thumb. Straighten the car on exit to get the strongest acceleration.

To drift, start turning at about 55–70 km/h and tap the handbrake. Release it and feed in throttle to hold the slide. Lift or straighten the wheels to regain grip. On a phone, keep your steering thumb down and slide the other thumb from the handbrake to the gas. Link slides before the combo expires. Hard impacts cancel a drift. Sliding through a corner refills nitro faster.

The pause menu lets you cycle through three **Graphics** settings. **Auto** adapts resolution and reflection detail to sustained frame times. **Ultra** raises the resolution limit and renders sharper reflections. **Fast** reduces the rendering load, disables multisampling and draws a shorter view of the city. All three modes use the same simulation.

Graphics, paint, sound, display units, drift record and course times are saved locally when browser storage is available. Audio starts on the first key press or pointer gesture.

## Develop

Use Node.js 22.18 or later with npm. The runtime art is included, so you can play and build without installing Blender.

```sh
git clone https://github.com/gravyxbt/nightrun.git
cd nightrun
npm ci
npm run dev
```

Open the local URL printed by Vite. To test and build the game, run `npm test` followed by `npm run build`.

- `npm test` checks physics, AI, navigation, drifting, collisions, and every race.
- `npm run build` type-checks the project, creates a static web build in `dist`, and generates the standalone `dist/NIGHTRUN.html`.
- `npm run test:browser` builds the game and tests the offline file in Chrome. It compares speed, gear, and drift scores through the same corner using keyboard, simulated touch, and emulated gamepad inputs at different frame rates. Set `CHROME_PATH` to use a specific Chromium executable.
- `npm run test:webkit` checks the most recent build in Playwright WebKit. Install the matching browser with `npx playwright-core install webkit` once.
- `WIDTH=1920 HEIGHT=1080 npm run test:drive` drives Tower Rush in Chrome. It checks all ten gates and the saved result, then reports frame intervals, the finishing position and the internal rendering resolution.
- `npm run capture -- .playtest/new` captures gameplay, garage, map and touch views in Chrome. The optional `SHOTS=bridge,lineup,drift` filter limits the run. The script uses fixed poses for still scenes and repeatable inputs for driving shots.
- `node tools/compare.mjs .playtest/old .playtest/new assets/NIGHTRUN-comparison.html` embeds two complete capture sets in a portable side-by-side gallery with draggable dividers.
- To compare two drives, run `node tools/capture-motion.mjs before /path/to/previous/game` and `node tools/capture-motion.mjs after`. Both game directories need installed dependencies. Then run `node tools/compare-motion.mjs before after` with FFmpeg available. The encoder checks all 286 poses before writing the 30 fps video.
- `npm run preview` serves the static build.
- `node tests/release.mjs` checks that the public game matches the latest local build byte for byte, including its social preview and offline file. Pass a build directory as the first argument to check a separate release.

## Hosted game

The Vercel project is `nightrun-shinsei`. It serves the static Vite build in `dist`. To check the live game without publishing anything, run `NIGHTRUN_URL=https://nightrun-shinsei.vercel.app/ node tests/browser.mjs`. This runs the driving and menu tests in a fresh Chrome session.

For a new release from the linked workspace, run `npm test`, then `vercel build --prod`. Run `node tests/browser.mjs` to check the standalone game from that build. Publish the same build with `vercel deploy --prebuilt --prod`.

## Art and simulation

The eight editable Blender scenes in [sources](sources/) cover the Kairi R, both opponents, civilian traffic, buildings, the bay, trees, gantries and people on the promenade. The Python builders in [tools](tools/) export the runtime GLBs to [public/models](public/models/). The city is assembled from reusable Blender pieces in [src/city.ts](src/city.ts). Three civilian body styles each have three trim variants. The people stay on the sidewalks and around the waterfront.

The Three.js renderer combines dynamic environment and planar reflections with volumetric exhaust flames, tire spray and skid marks that follow the rear wheels. The game uses procedural Web Audio and interpolates between the 120 Hz physics updates for smooth motion at different display rates.

The Kairi R has a six-speed automatic and rear-biased all-wheel drive. Each axle shares its available grip between cornering, braking and acceleration. Braking shifts load onto the front tires. Steering response varies with speed, and stability assistance helps catch a slide as the driver unwinds the wheel. At parking speeds the simulation follows the direction of the wheels while allowing sideways motion from an impact to dissipate.

To regenerate the art on macOS, use Blender 5.3 and Python with Pillow, NumPy and SciPy. Run `npm run models` to rebuild the Blender files, GLBs and foliage. Set `BLENDER` for a custom Blender binary and `TREE_PYTHON` for a Python interpreter with Pillow. Rebuilding overwrites the corresponding generated files.

The wet asphalt combines [Kanda Asphalt](sources/materials/Kanda-Asphalt.tcraft), a layered TextureCraft surface, with [After Rain](sources/materials/After-Rain.sbs), a MaterialCraft graph. Run `python3 tools/asphalt.py` to bake those editable sources into the two packed WebP maps. Set `TEXTURECRAFT` and `MATERIALCRAFT` to override the app CLI locations. The optional `--author` flag recreates both project files from the Python definitions and overwrites manual edits.

Run `npm run textures` to rebuild the storefront, facade, sign, asphalt, moon and sky textures. The atlas painter uses the macOS Japanese font collection. The cloud bake in [tools/clouds.cpp](tools/clouds.cpp) requires a C++17 compiler. The browser only loads the exported models and textures.

[Third-party notices](THIRD_PARTY.txt) cover Three.js and the Barlow, Barlow Condensed and Rajdhani fonts. The build includes these notices in the offline file and in `dist/THIRD_PARTY.txt`.
