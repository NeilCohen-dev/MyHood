# Threat model and checklist

Status: **[x]** in the code now, **[ ]** required together with the feature named.

## What needs protecting

1. Friends' names, photos and likeness, and the real location of the neighborhood.
2. Fair play, once online.
3. The server, once there is one.

## Privacy

- [x] The real map, its raw download and `.env` are ignored by Git (`private/`, `public/maps/local/`).
- [x] Street photos were viewed online only. None are saved, so no faces or licence plates. Car plates in the game are blank.
- [x] `public/friends/local/` is ignored by Git, ready for photos.
- [ ] **Before publishing a build:** `npm run build` copies everything in `public/`, including the real map, into `dist/`. Anyone who can open the site can download it. Host only behind an invite.
- [ ] **Characters:** each friend agrees to appear; strip photo metadata (it can hold GPS); resize; easy removal.

## Untrusted data

- [x] Map files: size limit, version, types, ranges and list lengths checked; rebuilt field by field.
- [x] Names are drawn with `textContent` or canvas, never as HTML. Text-direction tricks are stripped.
- [x] Built page has a Content-Security-Policy limiting scripts to our own files. No `eval`.
- [x] Players see a generic error; details go to the console.
- [ ] **Player names and chat:** length and character rules on the server.
- [x] Saved settings (graphics, difficulty, time, music) are matched against the known values.
- [x] **Records:** version, known difficulties and number ranges are checked on loading; anything else is dropped (`tests/records.test.ts`). There is no checksum: its key would be in the page too, so it would not stop cheating.

## Cheating (server required)

- [x] Commands are clamped inside the simulation: extra speed, NaN and wrong types have no effect.
- [x] **Shooting:** the simulation owns fire rate, ammo, reach, pickups and what a bullet hits. Clients send "fire", never "hit".
- [x] **Zombies:** their hits, kills and the score are counted in the simulation. Records stay in the player's own browser and can be edited there, so they must never feed a shared leaderboard; that needs a server.
- [x] **Money and shop:** the simulation owns the money and checks place, price and stock of every purchase.
- [ ] **Online:** the server runs the simulation and counts ticks itself, so sending more commands does not move a player faster.
- [ ] **Online:** send only opponents a player could see or hear, against wallhacks.
- Not preventable in a browser: aim bots. Among friends, a kick button is the practical answer.

## Server (when online)

- [ ] Random, expiring invite codes; limit on attempts.
- [ ] Message size cap, schema check, per-connection rate limit, sequence numbers against replay.
- [ ] Origin check on the WebSocket, TLS, generic errors, no stack traces.
- [ ] Secrets only in environment variables, with names in `.env.example`.

## Dependencies

- [x] One runtime dependency (`three`); versions locked in `package-lock.json`.
- [x] The heights file is checked field by field before use, and lives in `private/`, which Git ignores.
- [x] The hand-made place file is checked the same way, and everything it adds to the map passes `validateMap` again. Shop names are drawn on a canvas, never as HTML.
- [x] Downloaded materials come from one fixed host and are checked against the published MD5, which catches damage in transfer.
- [x] Car models are untrusted files: read as data only, pinned by SHA-256, and rebuilt from their shapes, so no picture, script or link from the original reaches the game.
- [ ] **Before publishing:** the CC BY licence is what the uploader declared; check it again, and that car makers' badges are acceptable.
- [x] The dev server listens on this computer only.
