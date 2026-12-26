/**
 * Imports a whole city of Israel from OpenStreetMap into `store/world/`:
 *
 *   npm run import:city -- "אשדוד" Ashdod_city
 *   npm run import:city -- "אשדוד" Ashdod_city --data ashdod.json
 *
 * The first argument is the name of the city as OpenStreetMap writes it (in
 * any of its languages), the second the name of the `.world` file. The map holds
 * the buildings inside the municipal border, and the roads up to `ROAD_BELT`
 * metres outside it. `--data` reads a saved Overpass answer, or saves the answer
 * there when the file does not exist yet.
 *
 * The world is made by the code of the world editor, compiled into `js/`.
 * Before it is written, a whole Rush Hour runs in it; a city that nobody can
 * leave, or where the junction rules lock cars in, is refused. `--no-check`
 * skips that. A new city also needs `npm run store:manifest`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const NAME_KEYS = ['name', 'name:he', 'name:en', 'name:ar', 'name:ru'];

/**
 * Roads this far (m) outside the border belong to the map. Without them most
 * ways out are cut off in the middle of an interchange, and the whole city
 * queues for the one that is left.
 */
const ROAD_BELT = 1500;
const ROADS =
  'way["highway"]["highway"!~"pedestrian|footway|cycleway|path|service|' +
  'corridor|track|steps|raceway|bridleway|proposed|construction|elevator|' +
  'bus_guideway|no"]["access"!~"private"]';

/** The drivable roads in and around a city, and the buildings inside it. */
export function cityQuery(name) {
  const quoted = JSON.stringify(name);
  const borders = NAME_KEYS.map(
    (key) =>
      `  relation(area.country)["boundary"="administrative"]` +
      `["admin_level"="8"]["${key}"=${quoted}];`,
  );
  return `[out:json][timeout:180];
area["ISO3166-1"="IL"]["admin_level"="2"]->.country;
(
${borders.join('\n')}
)->.border;
.border map_to_area->.city;
way(r.border)->.line;
(
  ${ROADS}(area.city);
  ${ROADS}(around.line:${ROAD_BELT});
  way["building"](area.city);
);
out body;
>;
out body;`;
}

async function fetchCity(name) {
  const response = await fetch(OVERPASS, {
    method: 'POST',
    headers: { 'User-Agent': 'osm-import-script/1.0' },
    body: new URLSearchParams({ data: cityQuery(name) }),
  });
  if (!response.ok) {
    throw new Error(
      `The OpenStreetMap server answered ${response.status}. It is shared ` +
        'and limits its users: wait a minute and try again.',
    );
  }
  const text = await response.text();
  const { elements, remark } = JSON.parse(text);
  // A query that ran out of time or memory answers 200 with half the data.
  if (remark) throw new Error(`The answer is not complete: ${remark}`);
  if (elements.length === 0) throw new Error(`No city is called "${name}".`);
  return text;
}

/** The compiled modules of `js/`, which `tsc` writes. */
async function loadApp() {
  if (!existsSync(join(ROOT, 'js', 'world', 'osmImport.js'))) {
    throw new Error('js/ is missing or old: run "npm run rebuild" first.');
  }
  // The Start marking loads its picture; Node has no pictures.
  globalThis.Image ??= class {
    addEventListener() {}
  };
  const modules = await Promise.all(
    [
      'math/graph/graph.js',
      'math/primitives/point.js',
      'math/osm-importer/osm.js',
      'world/osmImport.js',
      'world/world.js',
      'world/markings/start.js',
      'world/generation/worldGenerator.js',
      'world/generation/generationProgress.js',
      'math/utils.js',
      'simulation/flow/rushHourRun.js',
    ].map((file) => import(new URL(`../js/${file}`, import.meta.url).href)),
  );
  return Object.assign({}, ...modules);
}

/** Streets a learning car can start on. */
const START_ROADS = /^(primary|secondary|tertiary)$/;

/** Puts the start of the training pages on a main street near the middle. */
function addStart(app, world) {
  const { segments } = world.graph;
  const middle = { x: 0, y: 0 };
  for (const { p1 } of segments) {
    middle.x += p1.x / segments.length;
    middle.y += p1.y / segments.length;
  }
  const distance = ({ p1, p2 }) =>
    Math.hypot((p1.x + p2.x) / 2 - middle.x, (p1.y + p2.y) / 2 - middle.y);
  const isLong = (segment) => segment.length() > 4 * world.roadWidth;
  const street = segments
    .filter((s) => START_ROADS.test(s.highwayType ?? '') && isLong(s))
    .reduce((a, b) => (a && distance(a) <= distance(b) ? a : b), undefined);
  if (!street) return;
  const { p1, p2 } = app.laneGuidesForSegment(street).at(-1);
  const start = new app.Start(
    new app.Point((p1.x + p2.x) / 2, (p1.y + p2.y) / 2),
    street.directionVector(),
    world.roadWidth / 2,
    world.roadWidth / 2,
  );
  start.setAnchor(world.graph);
  world.markings.push(start);
}

/** Opens the world above the middle of the city. */
function centerView(app, world) {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of world.graph.points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  world.zoom = 10;
  world.offset = new app.Point(-(minX + maxX) / 2, -(minY + maxY) / 2);
}

/** @param data - An Overpass answer. */
export async function buildCity(app, data) {
  const world = new app.World(new app.Graph([], []));
  app.drainGenerator(app.applyOsmGen(world, app.Osm.parseRoads(data)));
  addStart(app, world);
  centerView(app, world);
  await world.generateAsync({ roads: true, buildings: true, trees: true });
  return world;
}

/** Cars that the junction rules may lock in, per car of the city. */
const FREED_SHARE = 0.001;

/**
 * Runs the default morning, at most until four hours after the last car has
 * left its house. `refusal` says why the city cannot be used, if it cannot. A
 * long jam is no reason, as long as it keeps moving.
 */
export function checkCity(app, world) {
  const run = new app.RushHourRun(world, app.DEFAULT_RUSH_HOUR, () =>
    app.mulberry32(1),
  );
  const report = {
    exits: run.exits,
    lights: run.lightColors().length,
    leftOut: run.buildingsLeftOut,
    problem: run.problem,
    mostDriving: 0,
  };
  const deadline = app.DEFAULT_RUSH_HOUR.windowEnd + 4 * 3600;
  /** When the last car left the city. */
  let lastExit = 0;
  let arrived = 0;
  while (!run.problem && !run.isFinished && run.counts().time < deadline) {
    run.advance(60);
    const counts = run.counts();
    report.mostDriving = Math.max(report.mostDriving, counts.driving);
    if (counts.arrived > arrived) lastExit = counts.time;
    arrived = counts.arrived;
  }
  const counts = run.counts();
  const isStuck = !run.isFinished && counts.time - lastExit > 10 * 60;
  const refusal = run.problem
    ? `no rush hour: ${run.problem}`
    : counts.freed > Math.max(2, counts.total * FREED_SHARE)
      ? `the junction rules locked in ${counts.freed} cars`
      : isStuck
        ? 'the traffic does not move any more'
        : null;
  return { ...report, ...counts, refusal };
}

async function main([name, file, ...options]) {
  if (!name || !/^[\w-]+$/.test(file ?? '')) {
    throw new Error(
      'Usage: npm run import:city -- "<name in OSM>" <File_name>',
    );
  }
  const app = await loadApp();
  const saved = options[options.indexOf('--data') + 1];
  const hasData = options.includes('--data') && existsSync(saved);
  const text = hasData ? readFileSync(saved, 'utf8') : await fetchCity(name);
  if (options.includes('--data') && !hasData) writeFileSync(saved, text);

  const world = await buildCity(app, JSON.parse(text));
  const json = JSON.stringify(world);
  console.log(
    `${file}: ${world.graph.segments.length} roads, ` +
      `${world.buildings.length} buildings, ${world.markings.length} markings, ` +
      `${(json.length / 1e6).toFixed(1)} MB`,
  );
  if (!options.includes('--no-check')) {
    const report = checkCity(app, app.World.load(JSON.parse(json)));
    console.log(JSON.stringify(report));
    if (report.refusal) throw new Error(`Not saved: ${report.refusal}.`);
  }
  writeFileSync(join(ROOT, 'store', 'world', `${file}.world`), json);
}

const runDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (runDirectly) {
  await main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
