# Architecture

Browser third-person shooter in TypeScript, Three.js and Vite. One rule shapes everything: **the simulation decides, everything else shows or asks.**

```
keyboard/mouse -> PlayerCommand -> Simulation (60 Hz) -> PlayerState, CarState, SimEvent -> Renderer, HUD, Sound
                                      ^
.env, street-styles.json, building-heights.json, place.json -> tools/import-map -> map JSON -> validateMap
polyhaven.com -> tools/fetch-assets -> public/assets/polyhaven -> Renderer
```

| Folder | Owns | May not touch |
|---|---|---|
| `src/config` | Speeds, limits, colours, sizes | any logic |
| `src/core` | State machine, fixed-step loop, events | anything about this game |
| `src/map` | Map format, validation, OpenStreetMap conversion | Three.js, DOM elements |
| `src/sim` | Movement, driving, collisions, weapons, health, zombies, where the camera hangs | Three.js, DOM, clock, `Math.random` |
| `src/render` | Three.js scene | game state (reads only) |
| `src/input` | Keyboard and mouse to `PlayerCommand` | simulation |
| `src/audio` | Sounds, made from `SimEvent` | simulation |
| `src/ui` | Menus, HUD, minimap | simulation |
| `src/app` | State machine wiring, session lifetime | - |
| `tools` | Offline map importer and material download; `tools/dev` holds a viewpoint tool | - |

`tests/simulation.test.ts` fails if core, map, sim or config import rendering, UI, input or app code.
Folders for `net` and a `server` are added with their first feature.

## States

`MENU -> LOADING -> PLAYING <-> PAUSED -> MENU`, and `PLAYING -> GAME_OVER` once a dead player has fallen.
Each state's `enter` returns its own cleanup, and the machine always runs it on exit. That is what removes listeners, screens and the frame loop.
A `GameSession` lives from LOADING until MENU. The `Renderer` lives as long as the page and only swaps map scenes.

## Time

The simulation always steps 1/60 s. Frames over 0.25 s are cut, and drawing interpolates between the last two steps. Mouse look is applied per frame, so aiming has no added delay.

## Streets

OpenStreetMap gives building outlines and roads. Everything else is generated, always the same for the same input:

1. `private/street-styles.json` names the look of each street seen in photos. The looks are in `src/config/streetStyles.ts`.
2. A street that was not seen copies the seen street closest to it on average (`assignStyles`).
3. `private/building-heights.json` holds outlines and heights measured from satellites. `src/map/measured.ts` gives each mapped building its measured height, adds the buildings OpenStreetMap lacks, and puts those past the boundary in `backdrop`, which is only drawn.
4. Satellite heights are blurred, so `floorsFrom` turns them into whole floors. Its limits were set by comparing them with street photos. Without the heights file, floors are guessed from size and street.
5. Roof and wall come from the nearest street that describes buildings. About half of the box-shaped two-storey homes get a smaller upper storey (`setBack`); which ones is invented.
6. Long narrow outlines, and tall ones, become shared blocks of the 1970s (`isBlock`): concrete bands, closed balconies, pierced-block staircases, boilers on a flat roof (`render/blocks.ts`). Everything else is a private home, whose yard is walled halfway to each neighbour with one gate to the street.
7. `private/place.json` holds what people know about the place and wins over all of the above: the boundary, the start point, corrected buildings (`known`), squares, shopfronts (each with a `kind`: grocery, kiosk, restaurant or falafel), playground equipment, parking lines, single trees and the fence of a known home (`fence`). `known` with `absent` removes a building that was mapped by mistake; `omitWays` drops mapped roads that `roads` draws better. Generated fences give way to places and walls laid out by hand. All positions are metres from its `lat`/`lon`, which must match `.env`. `src/map/place.ts` reads it.
8. Trees, parked cars, power lines and lamps are placed along the streets. They are part of the map file, because players collide with them.

To correct a street or a building, edit the styles or place file and run `npm run map:import`.

## The edge

Players stay inside `boundary`, a ring that follows real streets. A hedge marks it, and concrete roadblocks stand where it cuts a road, so the street beyond stays visible. The map file still covers a square, because the ground is painted from one square picture; at 950 m that is about 4 pixels per metre, which softens thin road paint.

## Hills

The ground is level except for `hills` in the map: ovals with a middle, two radii, a turn and a height, entered in `private/place.json`. `groundHeight` in `src/map/terrain.ts` is the only answer to how high the ground is; walking, landing, driving and drawing all ask it.

- `validateMap` refuses hills steeper than `MAP_LIMITS.maxSlope`, and hills under a building or a shopfront, because those are drawn from height 0.
- Everything is laid out on level ground and lifted once while the map is built (`render/hills.ts`). Plants and cars ask for the height themselves, because they are placed again as the player moves.
- Collision stays flat, seen from above. Walls block at any height.

## Crouching

Holding `Tab` crouches. The simulation owns it (`PlayerState.crouch`, 0 to 1), and hits take it into account; the camera only follows. There is no sprinting or jumping while crouched.

## Driving

`E` beside a parked car gets in, and `E` again gets out once the car has almost stopped. All numbers are in `VEHICLE` (`gameConfig.ts`); top speed is defined as 2.5 times running speed.

- `src/sim/vehicle.ts` moves the car: it turns about its rear axle, grip limits steering at speed, and it collides as three circles, moved in steps short enough that thin walls stop it.
- `CollisionWorld` holds every parked car as a box. The driven car is taken out and put back where it is left. Doors do not open through fences, and the driver leaves by the first side that is free.
- While driving, `PlayerCommand.yaw` is the turn of the head, not of the car.
- `render/tiles.ts` cuts fixed batches into squares of 170 m, so whole squares out of sight are skipped, and hides squares whose parts would be only a few pixels large. Without it the large map took 22-31 ms per frame. Trees have three levels of detail per square (`Foliage`).
- Car models are listed in `config/carModels.ts`. `npm run cars:build` fetches each original once into `private/cars`, checks its SHA-256, drops its pictures (they can show number plates), scales it to real size and writes three simplified versions to `public/assets/cars`. To add a car: add an entry, run with `-- --profile`, and copy the printed heights into `render/carShape.ts`. The map only says hatch, suv or van; `MODELS_FOR` picks the model.
- `render/cars.ts` (`Fleet`) draws parked cars in batches per model and distance; about 1.5 ms per frame on the busiest streets. The driven car leaves its batch, and `render/cockpit.ts` draws what the driver sees: the real bonnet and mirrors outside, the Swift model's own cabin inside. `CAR_VIEW` holds the crash nod.
- The cabin (`config/cabin.ts`): the original file paints every piece the same black, so the finish of each piece is listed by its number in the file. `cars:build` merges the pieces by finish into `cabin.glb` (2.7 MB, 91,000 triangles, drawn only while driving). Every model uses this cabin, stretched by `CABIN_FIT`, because the Tucson file has no usable one; the emblem on its wheel comes from `render/badges.ts`. `render/dials.ts` draws the instruments; the engine speed is only a picture that follows the car's speed. The mirrors reflect the sky, not the street behind, which would mean drawing the street twice. To see the pieces: `tools/dev/interior.js`.
- Kerbs and flower beds do not stop a car. Covered cars cannot be driven. Nobody else can see the driven car from outside yet; that comes with other players.

## Weapons

`R` picks up the weapon at the player's feet, otherwise it reloads. All numbers are in `config/weapons.ts`: six guns and the grenade, in three slots (long, pistol, grenades). A full slot swaps, and the old gun stays on the ground for a while.

- The map lists where weapons lie (`weapons` in `private/place.json`: kind, place, turn, height). They return some time after being taken. `tests/weapons.test.ts` checks that each one can be reached.
- `sim/shotWorld.ts` answers what a bullet hits, with heights: walls, tiled roofs, fences, cars, posts, furniture, ground and hills. Bullets are instant rays. They pass through leaves and shade cloth. Fixture heights in `config/fixtures.ts` are estimates.
- `sim/arsenal.ts` is the state machine of the hands (empty, equipping, ready, reloading, throwing). `sim/grenades.ts` moves grenades by swept steps, so they do not pass through walls.
- Each tick leaves a list of `SimEvent`. The session hands it to the renderer, the sound and `app/viewKick.ts`. Recoil is part of the aim that is sent, so bullets go where the crosshair is; the trembling after an explosion is only seen.
- `render/viewModel.ts` draws the weapon in hand in the front slice of the depth range, so it never sinks into a wall; ambient occlusion skips that slice. `render/effects.ts` holds flashes, holes, smoke, casings and explosions in fixed pools.
- Models: `npm run weapons:fetch` (SHA-256 checked) and `npm run assets:fetch`. `config/weaponModels.ts` says how each is turned, scaled and held. To check one: `tools/dev/weapons.js`.
- Sounds are built from noise and tones (`config/sounds.ts`); there are no sound files.
- Cars show sparks but no holes, because their marks would have to move with them.

## Health

`sim/health.ts` turns bullets, blasts, crashes and zombie blows into lost percent; the numbers are in `config/health.ts`. `sim/body.ts` answers where a bullet meets a standing or crouching body (head, body, legs) and serves players and zombies alike. A crash is measured over three ticks, because a car loses its speed in more than one.

## View from behind

`sim/chase.ts` decides where the camera hangs (`config/chase.ts`), because the simulation needs it too: the crosshair lies on the camera's line, the gun does not, so each shot first asks what the crosshair touches and then fires there from the eyes. Walls push the camera in. `V` switches to the player's own eyes, a telescopic sight does so while it is raised, and drivers always look through the windscreen.

## People

- `config/people.ts` holds the skeleton, outfits and gait. `render/figure.ts` melts capsules into clothes, face and hair (`render/melt.ts`); no model files. `render/person.ts` moves the bones from the pose alone: feet stand still on the ground, hands reach for the weapon.
- `PLAYER_OUTFIT` stands in until the friends' characters arrive. To check poses: `tools/dev/person.js`.

## Zombies

- `config/modes.ts` holds the four difficulties and everything zombies can do. `sim/horde.ts` runs waves, movement, blows and the score; `Simulation` has one only in that mode.
- `sim/wayfinder.ts` floods the squares around the player about three times a second, and all zombies follow the same flood, so a bigger crowd costs almost nothing more. Whoever finds no way for some seconds is taken out and arrives elsewhere.
- They arrive on streets the player can walk to, out of sight if possible. All randomness comes from the simulation's own generator, so the same commands give the same match.
- `sim/corpse.ts` moves the dead as a stick that falls, flies, bounces and comes to rest (`config/corpse.ts`). A moving car kills whoever it meets and throws them ahead; bullets and grenades move bodies too, without counting as hits. Bodies are stopped by walls but, like everyone, not by what they fly over.
- `render/crowd.ts` draws each with one mesh and uses bodies again.
- `config/breeds.ts` holds the kinds (walker, runner, brute, bomber, and a boss every five waves), `config/people.ts` how each looks. A bomber hisses, swells and bursts; shooting it from afar sets it off there. The boss charges, and its blows wreck cars.
- `X` stabs with a knife (`MELEE` in `config/weapons.ts`): for when the magazine is empty.
- To play by script and look at one moment: `tools/dev/play.js`.
- Free Roam is the same game without a horde. PvP is shown as coming soon: it needs a server (see [security](SECURITY.md)).

## Money, shop and supplies

- Kills and cleared waves pay (`config/economy.ts`). `sim/shop.ts` sells at one counter only: the shopfront of kind `SHOP.kind`, the kiosk. A map without one has no shop. `B` opens the list there and the number keys buy; the game goes on meanwhile. `N` calls the next wave early.
- A client asks for "item 3". The simulation checks place, price and stock.
- `sim/supplies.ts` lays first-aid kits along the streets and lets the dead drop bonuses: double damage, full ammo, and a bomb that clears the street (`config/supplies.ts`).

## Broken cars

Crashes, bullets, blasts and zombie blows wear a car down (`CAR_HEALTH` in `gameConfig.ts`): it smokes, then loses power, then burns for some seconds and blows up. A burning car can be left at higher speed than others. The wreck stays, still blocks the way and cannot be driven. Neighbouring cars take part of the blast, so a row of them can go up one after the other.

## Night

The menu switches between day and night (`config/times.ts`); the map view is built anew for it. The simulation does not know what time it is.

- `render/nightSky.ts` paints stars and moon; the moon takes over the light that casts shadows.
- `render/nightLights.ts` has a fixed number of real lights, set by the graphics quality, that move to the nearest lamps and shops. All others are painted glow. Each real light costs time on every pixel, so do not add many. Measured at night, high quality, 1200 x 700: 44 to 49 frames per second, also with 34 zombies.
- Lamps, windows, signs and shop interiors carry `userData.night`, which lights them up.
- The torch (`T`) and headlights are one spot light. It casts no shadows, so it shines through walls; the owner's own hands get only a trace of it (`render/torchless.ts`).

## Music and records

- `app/tension.ts` turns wave, closeness of the crowd, wounds and the boss into one number, and `audio/music.ts` plays to it. The menu can switch music off.
- `app/records.ts` keeps the best wave, score and kills of each difficulty in the browser.

## Entry screen

`ui/menu.ts` is up at once; `app/menuFilm.ts` then plans camera rides along the longest clear streets of whatever map is loaded. The view built for the film is used for the first match, so starting takes a moment only. Texts are English; street and shop names stay as they are on the real signs.

## Picture

`render/post.ts` draws the scene to a high-range target, darkens corners and contact points at half resolution (ambient occlusion), then adds clouds, tone mapping, contrast and slight grain in one last pass. Its settings are `VIEW` in `gameConfig.ts`. Ambient occlusion is off at low quality.
Shop fronts (`render/shops.ts`), rubble walls (`render/stonework.ts`) and road paint (`render/ground.ts`) are built from shapes and generated textures. Shop interiors are painted behind the glass; nobody can enter.
The restaurant's covered terrace (`render/terrace.ts`) can be entered: its posts in `config/fixtures.ts` form the walls and leave the opening free.
Roads of kind `main` have paved parking bays. `dressStreets` puts the cars half off the road (`STREETSCAPE.bayOffset`), and `render/ground.ts` paves the ground and moves the kerb wherever such a car stands. The `mainStreet` style sets the trees and hedges.
Areas of kind `lawn` are mown grass with a low edge, kept free of scattered trees. A known building in `private/place.json` may be split into `parts` with their own `roofs`; the parts share one colour. Roof kind `eaves` is a flat roof with a strip of tiles down to the street.
`dirt` is bare soil and `orchard` is planted in rows outside the boundary. Roof kind `slate` is a grey tiled roof. Homes get red tiles unless `known` in `private/place.json` says otherwise; those entries were checked building by building against the 2026 aerial photo. `tools/dev/plan.js` draws a numbered plan at the scale of that photo for the next comparison.
Trees and hedges near the player use a detailed model and the rest a light one (`render/foliage.ts`).

## Trade-offs

- **Generated look, not photographs.** Street photos were only looked at. No photo is stored or shown, so houses resemble the street's style, not each real house.
- **Every car collides as the same 4.4 x 1.8 m box**, whatever its model, so the look can change without touching the simulation.
- **Trees are built in code.** Ready-made realistic trees have millions of triangles each. Ours use about 3,000 up close and 500 far away.
- **Three quality levels** in the menu trade sharpness, shadows and tree detail for speed.

- **Hand-written collision, no physics engine.** Circles against building outlines are enough, and stay repeatable on a server. Players cannot climb on roofs.
- **Simulation without a server first.** It already accepts only sanitized commands, so a server can run the same class. Prediction and reconciliation still have to be written.
- **Map converted ahead of time.** Players never contact OpenStreetMap, and a bad download fails at import.
