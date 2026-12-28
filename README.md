# MyHood

A browser shooter set in a real neighborhood: zombie waves in four difficulties, or free roam. PvP is planned.

Requires Node.js 24.

    npm install
    npm run assets:fetch # free materials, about 75 MB
    npm run cars:build   # real car models, about 17 MB
    npm run weapons:fetch # weapon models
    npm run dev          # http://localhost:5173
    npm test
    npm run typecheck

Main keys: `WASD`, mouse, `R` reload or pick up, `G` grenade, `X` knife, `E` car, `B` shop (at the kiosk), `N` next wave, `T` torch. All of them are under Controls in the menu, next to the switches for night, graphics and music.

Own neighborhood: copy `.env.example` to `.env`, fill in coordinates, run `npm run map:import`. Without it, a small made-up map loads. Shops, playgrounds, the boundary and corrected buildings go into `private/place.json` (see [architecture](docs/ARCHITECTURE.md)).

See [architecture](docs/ARCHITECTURE.md) and [security](docs/SECURITY.md). Building heights: [GlobalBuildingAtlas](https://github.com/zhu-xlab/GlobalBuildingAtlas) (TUM), CC BY-NC 4.0, so **this game must not be sold** while it uses them. Added outlines: Microsoft, ODbL. Materials: [Poly Haven](https://polyhaven.com), CC0. Cars: [Suzuki Swift](https://sketchfab.com/3d-models/218c3c0c6afd4d0eb343bd50d8868fd0) by Casacade Models and [2015 Hyundai Tucson](https://sketchfab.com/3d-models/7674a3bd168a451daf73fc0a33d39589) by razor24, CC BY 4.0, simplified and recoloured, via [Objaverse](https://objaverse.allenai.org). Weapons: authors listed in the game menu and in `src/config/weaponModels.ts`, CC BY 4.0. Map data © OpenStreetMap contributors (ODbL).
