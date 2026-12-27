import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { MenuFilm } from '../src/app/menuFilm.ts';
import { MENU_FILM } from '../src/config/menu.ts';
import { depthInside } from '../src/map/geometry.ts';
import { validateMap } from '../src/map/validateMap.ts';
import { CollisionWorld } from '../src/sim/collision.ts';

test.each(['public/maps/demo.json', 'public/maps/local/neighborhood.json'].filter((path) => existsSync(path)))('the film behind the menu stays on free streets of %s', (path) => {
  const map = validateMap(JSON.parse(readFileSync(path, 'utf8')));
  const [film, world] = [new MenuFilm(map), new CollisionWorld(map)];
  for (let t = 0; t < MENU_FILM.seconds * MENU_FILM.shots; t += 0.5) {
    const { x, z, light, zombies } = film.at(t);
    expect(world.isFree(x, z, 0.5)).toBe(true);
    expect(depthInside(x, z, map.boundary)).toBeGreaterThan(0);
    expect(light).toBeGreaterThanOrEqual(0);
    expect(zombies.length).toBeGreaterThan(2);
  }
});
