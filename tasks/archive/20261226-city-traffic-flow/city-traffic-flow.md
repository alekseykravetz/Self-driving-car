# City traffic: a flow of cars without neural networks

**Status:** done, all 7 stages · **Branch:** `claude/rush-hour-stage-7` · **Archived:** 2026-12-26. Written 2026-12-25 against `master` 05ec390.

## Goal

Import a city, let thousands of simple cars out of its houses (for example "at 8 in the morning everybody drives out of the city") and see **where and why jams form**. A car does not think with a neural network: it follows its lane along a known route and keeps its distance.

## Main condition: break nothing that exists

Training, the race, Live Traffic, human training and saved brains stay as they are. The new mode is **a page of its own with a card of its own on the landing page**.

- Not changed: `ts/car/`, `ts/neural-network/`, `ts/simulation/genetics/`, `ts/simulator/{training,traffic,racing,humanTraining}/`, `ts/world/trafficManager.ts`, the `.world` format.
- Shared code only gets additions: a new optional parameter, with the old behaviour as the default. Expected places: `ts/math/heatmapGrid.ts`, `ts/rendering/heatmapRenderer.ts`, the parameter type of `recordHeatmap` in `simulatorShell.ts`.
- Existing tests are not edited to fit the new code. Every stage ends with a green `PW_CHANNEL=chrome npm run check`.

## What the investigation showed (Ashkelon_city.world)

The numbers come from throwaway scripts over the world files; nothing was run in the app.

| Fact                                                                                                                                  | Consequence for the plan                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 19,854 segments, 461 km, but only about 5,000 stretches between junctions                                                             | Compress the graph into links; movement and statistics work on links                               |
| 9 dead ends of major roads that can be driven out of                                                                                  | City exits are found automatically                                                                 |
| Of 10,011 buildings, 9,920 have a way to an exit; 30 have none, and 61 have no suitable road nearby                                   | The "everybody leaves the city" scenario is possible with this data; the rest is shown as a number |
| One reverse Dijkstra from all exits at once: about 25 ms                                                                              | Build **one route tree per exit**, not one A\* per car                                             |
| The distance formula (IDM) for 10,000 cars: about 0.08 ms per step                                                                    | That is the formula alone, without junctions and drawing, but the margin is large                  |
| 104 of 107 groups of traffic lights consist of a single light                                                                         | Today such a light is **never red** (`TrafficManager.step`). We need phases of our own             |
| Almost a third of the segments (5,734) are roundabouts                                                                                | "Give way to whoever is on the ring" is required, not a "later"                                    |
| 80% of the segments have no `maxSpeed`                                                                                                | A table of speeds by road type is needed                                                           |
| Buildings in the file have only an outline and a height, and for 95% the height is the default (200); the building type is not stored | A house cannot be told from a shop or a tower block; the number of cars per house is a setting     |
| If everybody drives to the nearest exit, three exits get 2,136, 2,594 and 2,400 cars, and two get none                                | Shares per exit are needed as a setting, or the result is decided in advance                       |

Two more traps in the code:

- `laneGuidesForSegment` alternates the lane directions one by one on a two-way road. That is right for 2 lanes and wrong for 4. We build our own lanes: traffic keeps right, and right of the direction is `(-dir.y, dir.x)`.
- The heatmap counts **how many cars were in a cell**, not the delay. A busy road that flows and a dead jam are both red. `idleFrames` is collected but not drawn. We reuse the grid and the drawing and add a "lost speed" measure.

## Design

```
houses + departure time ─▶ demand ─▶ route (one tree per exit) ─▶ movement in lanes ─▶ statistics per link
                                                                  ▲ lights, rings,        │
                                                                    precedence            ▼
                                                                               heatmap, list of bottlenecks
```

All logic is in `ts/simulation/flow/` (layer 4, no DOM, tested in Node):

| File              | What it does                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| `roadNetwork.ts`  | `Graph` → directed links: polyline, length, number of lanes in their own direction, speed; nodes and allowed turns |
| `routing.ts`      | Reverse Dijkstra from every exit by travel time: "which link comes next"                                           |
| `demand.ts`       | House → nearest point on a road; departure time and city exit; randomness from `RandomSource`                      |
| `flowEngine.ts`   | Arrays with the state of the cars, the order of the cars in each lane, the movement step                           |
| `carFollowing.ts` | IDM: a pure acceleration function                                                                                  |
| `laneChange.ts`   | Lane changes: required ones (towards the turn) and overtaking                                                      |
| `junctions.ts`    | Who may enter a junction: light, ring, "give way" sign, precedence of the road, traffic from the right             |
| `signalPlan.ts`   | Groups nearby lights into one junction and gives them phases                                                       |
| `flowMetrics.ts`  | Per link: flow, average speed, delay, queue length; the search for bottlenecks                                     |

Page: `html/rush-hour.html`, `ts/rush-hour/entry.ts`, `ts/simulator/rushHour/rushHourSimulator.ts` (extends `SimulatorShell`), panel `ts/ui/organisms/rushHourPanel.ts`. The page has no brain, but `SimulatorPageHost` requires a `networkCanvas`: a hidden one, as in `html/race.html`.

### Decisions

- **Time.** The engine moves in fixed ticks of 0.2 s of model time and the picture is interpolated. The speeds ×1 / ×10 / ×60 change only the number of ticks per frame, so the result does not depend on them. At ×60 the rush hour takes a minute.
- **Traffic lights.** `world.update()` is called once per step, as the rule demands; then the phases of `signalPlan.ts` are written into `light.state`. `TrafficManager` does not change.
- **Leaving the house.** A car leaves its house when there is a gap. If there is none it waits at the house, and that wait counts as delay too.
- **A junction is not blocked.** A car does not enter when there is no room behind the junction. If a car stands longer than a threshold (2 model minutes at the head of a queue with a free way out), it is moved on and **a counter shows** such cases. A growing counter means an error in the rules, not a jam.
- **Drawing.** Only the visible cars: a sprite through `drawCar` close by, plain rectangles in one pass from far away. The colour by speed comes from a short palette, so that the sprite cache does not grow.
- **A bottleneck** is a link that stands while the next one moves. That finds the head of a jam and not its whole tail.

## Stages

Every stage was planned as a pull request of its own; in the end they went in together, with one commit per stage.

### 1. Road network and routes

`roadNetwork.ts`, `routing.ts`, the search for exits. No interface.

Done when: small graphs cover one-way traffic, 1/2/3/4 lanes, the right-hand side, a ring and an unreachable node; 9 exits are found in `Ashkelon_city`; a complexity test shows almost linear growth.

**Done 2026-12-25.** `Ashkelon_city`: 5,046 roads = 7,025 directed links, 9 exits; 35 links (0.5%) have no way out. Building the network takes about 50 ms, all 9 trees about 25 ms (Node). Rules that matter later:

- A link (`RoadLink`) holds the centreline of the whole road; a lane is `laneOffset(link, lane)` to the right of it, and lane 0 is the leftmost.
- A new link also starts where the type, lanes, speed or roundabout flag change, not only at a junction.
- A two-way road with an odd number of lanes: the extra lane goes to the direction in which the road was drawn (an assumption; the file does not say).
- A U-turn is allowed only where there is no other way on.
- Speed: the sign, else a table by road type; at most 30 km/h on a ring, and 20 km/h on one lane for both directions.
- An exit is a dead end of a `secondary` or larger road that can be driven out of. Hand-drawn worlds without road types have no exits.

### 2. Movement and demand

`carFollowing.ts`, `flowEngine.ts`, `demand.ts`; one lane per direction, junctions without rules for now.

Done when: cars do not run into each other; **departed = arrived + on the road**, with those waiting at home counted separately; the same seed gives the same result at ×1 and ×60; the flow of a free lane is a plausible 1,500–2,200 cars an hour.

**Done 2026-12-25.** The whole rush hour of `Ashkelon_city` (seed 1): 9,226 cars left and arrived, the last ones around 10:00; up to 4,000 on the road at once. Not one collision in all 36,000 steps. A step costs up to 0.3 ms (Node), so about 90 ms of work per second at ×60.

- 121 buildings send no cars: 91 have no suitable road within 150 m and 30 have no way to an exit. So there are fewer cars than the 9,700 that the areas give.
- Where roads merge, cars let each other in by turns ("zipper"); this is temporary, until the rules of stage 4. Crossing flows do not see each other.
- About 40 times per run a car brakes harder than possible in real life (more than 8 m/s²): the safeguard against collisions at merges. To be checked again after stage 4.

### 3. The page and the card on the landing page

A new card, page and panel: choice of world, "m² of house per car", departure window, Start / Pause / Reset, speed ×1 / ×10 / ×60, model clock, counters "on the road / arrived / waiting at home".

Done when: one can watch the city drive out; the page is in the table of `AGENTS.md`, `boot-smoke`, `fonts`, `phone-layout`, `landing-flow`, `docs/` and the gallery; the other pages pass their tests unedited.

**Done 2026-12-25.** The colour of a car shows its speed relative to the speed allowed on the street. The settings are locked while the city drives: Reset first.

- Moving and placing the cars costs less than 1 ms per frame. The slow part is drawing the city itself: `Ashkelon_city` in a 1440×900 window takes 7.5 ms per frame at zoom 15 (about 34 fps) and 29 ms at zoom 30 (10 fps). Live Traffic without cars is almost the same (27 and 10 fps). That is work for stage 7.
- Hand-drawn worlds have no exits, because their roads have no type. The page says so and suggests a city from OpenStreetMap.
- The heatmap is hidden until stage 6.

### 4. Junctions

`signalPlan.ts`, `junctions.ts`: lights with a real red, rings, "give way", minor roads, no entry without room.

Done when: there are tests for every kind; a rush hour of `Ashkelon_city` ends without an eternal jam, and the counter of cars that were moved on is close to zero.

**Done 2026-12-25.** The whole rush hour of `Ashkelon_city` with three different seeds: all 9,200–9,300 cars left and arrived, the last ones around 10:10. Locked-in cars: 0. Hard braking: 0 (about 40 in stage 2). Up to 5,000 cars on the road at once. A step costs up to 0.7 ms on average (Node), so about 200 ms of work per second at ×60.

- A car asks for permission to cross. It gets it when nobody drives across, there is a gap to merge into and there is room behind the junction. Whoever has precedence asks first. So cars never collide at a junction, whatever the rules.
- Whoever has waited 40 s is let in. Whoever has stood 120 s in front of a free road goes in any case and is counted. The counter is visible on the panel only when it is above zero: it is an error of the rules, not a jam.
- 106 of the 111 lights work. The other 5 face against one-way traffic (an import error) and stay off.
- A light that stands alone gives a red for pedestrians: 12 s. The source data has no phases; the durations are an assumption.
- All roads had one lane per direction in this stage (fixed in stage 5).

### 5. Several lanes

`laneChange.ts`: take the lane for a turn in advance, pass a slower car, merge where the road gets narrower.

Done when: a narrowing from 2 to 1 lanes in a test gives a queue before it and not after it; cars do not get stuck in the wrong lane.

**Done 2026-12-25.** The whole rush hour of `Ashkelon_city` with three different seeds: all 9,200–9,300 cars left and arrived, the last ones around 9:50 (around 10:10 in stage 4). Up to 3,600 cars on the road at once instead of 5,000. Locked-in cars: 0. Hard braking: 0. A step costs about 1.5 times as much as in stage 4.

- The city file has no lane arrows. The rule is derived: the left lane turns left, the right one right, and all lanes that continue go straight. Where a road gets narrower, the left lane ends. A ring can be left from any lane, letting the neighbouring one pass.
- A car looks for the lane of its turn 100 m ahead, and from 60 m on the car behind lets it in, one at a time. So lanes take turns where a road gets narrower.
- Whoever finds no gap within 10 s at the end of a wrong lane turns from that lane when nobody is near. There are 500–800 such turns in a morning (5–8% of the cars), most of them in two places: before the motorway exit and at a narrowing from 3 to 2 lanes.
- Overtaking only when the new lane leads the right way for another 250 m and is clearly faster. No overtaking on rings and near junctions.

### 6. Where the jams are

`flowMetrics.ts`; a "lost speed" mode of the heatmap; coloured links; a list of the worst places (street name, queue length, total delay) that takes the map there on a press; a chart of "cars on the road" over time.

Done when: with an artificial bottleneck the list names exactly that one first; the old heatmap mode on other pages has not changed.

**Done 2026-12-25.** On the Jams tab: a list of the eight worst places with the cause and the longest queue, a press takes the map there, a chart of the cars on the road, roads coloured by average speed, and a map of lost time.

- Lost time is booked to the **head of the queue** and not to the streets where it stands. Otherwise the full streets would lead the list instead of the junction that filled them.
- `Ashkelon_city`, the whole morning: the cars lose about 2,500 hours together. With two different seeds the first five places are the same and their order changes a little: the lights at דוד בן גוריון / עזרא יסודי, מנחם בגין / התעשיה and אריאל שרון / יצחק שמיר, the fork on מנחם בגין before the motorway exit, and the ring on יצחק רבין. (Stage 7 fixed an error that changed these numbers.)
- The loss includes the normal wait at a red light and speeding up after it: it is not only jams.

### 7. Scenarios and performance

Shares per exit, the shape of the morning peak, closing a road ("what if this road is closed") and comparing two runs. A measurement in the browser with 10,000 cars.

Goal: 10,000 cars in `Ashkelon_city` at ×1 with 60 fps on the work computer. If that fails, profile first.

**Done 2026-12-25.** On the Settings tab: the shape of the peak, shares of the exits, closed roads. On the Jams tab: "Keep this run" and a comparison of later runs with the kept one: a table, a second line in the chart, roads coloured by the difference.

- **Speed:** 60 fps with 10,640 cars at ×1 at any zoom (Chrome, built-in Intel graphics, 1920 × 1000); 44–52 from far away when the computer is busy. Roads and markings come from ready-made bitmaps. It is slower for about 1.5 s after a sudden change of zoom.
- **Shares:** everybody drives to a near exit, as far as the shares allow. Drawing the exit by lot according to the shares gridlocked the city.
- **Scenarios, `Ashkelon_city`, the whole morning, seed 1**, hours lost: normal peak 2,056, even flow 1,128, sharp peak 3,288. With מנחם בגין closed before the motorway fork (the side out of the city): 2,826, and the last cars leave at 9:55 instead of 9:47.
- With equal shares for all 9 exits, cars locked up the junctions of divided roads by waiting between the carriageways. Now only a car that can drive right through enters. That is why less time is lost than in stage 6 (it was about 2,500 hours). With equal shares the safeguard still frees 9 cars, all at one two-lane ring.

## Not in the first version

Pedestrians, parking, buses, accidents, new routes because of a jam, cars in the 3D camera, passing each other on a two-way road with a single lane (it counts as two independent directions with a low speed). AI cars and the flow are not mixed.

**Accuracy.** This is a tool for comparing: "worse here than there", "better after the change". A forecast in minutes needs real traffic counts and the number of cars per house.

## Decided 2026-12-25

1. **Cars by the area of the house**, not one per building. The outlines in `Ashkelon_city` add up to 3.78 million m²; the average building has 377 m² and half of them have less than 245 m².
2. **Departure window** 8:00–9:00, with the peak at 8:20.
3. **Where they go**: to the exit that is nearest by time; shares per exit in stage 7.
4. **Name** of the page and the card: Rush Hour.

The first two are settings on the panel; these are the defaults.

**One car per 380 m² of house** (decided 2026-12-25): about 9,900 cars in `Ashkelon_city`.

Done in stage 2:

- At most 10 cars per building: this affects the 44 largest buildings, probably shops and warehouses, and leaves about 9,700 cars.
- The fraction of a car is drawn by lot through `RandomSource`: a house of 190 m² gives a car half of the time. With ordinary rounding, 3,100 houses under 190 m² would not give a single car.
