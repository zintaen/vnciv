# Damage by degrees: the table

The rule stands in `web/js/ext/game/drive/blow.js` (energy, sharing, posts, trees, parts), its limits per part in
`web/data/game/hurt.json`. "Today" below is the game before it (December 2026).

Marks: [S] published source, opened and read, listed at the end. [D] worked out from physics or from [S]. [O] ours, to be tuned. [T] already in the game.
"Own speed" = the speed at which the thing's own mass would carry the energy it took in: v = sqrt(2E / m). hurt.json uses the same unit.

## 1. The one quantity

| Step | Rule | Mark |
|---|---|---|
| Closing speed | along the contact normal only, at the point of contact, spin included (crash.js `collide` already gives it) | T |
| Energy lost | E = 1/2 x mu x v^2 x (1 - 0.15^2); mu = the effective mass of the pair at that point (`eff` in `collide`), so a corner blow counts less than a square one | T/D |
| Scraping | friction work goes to paint and mirrors only, never to crush or fire | O |
| Shared by stiffness | both feel the same force, so each takes E x (stiffness of the other) / (sum). Softer takes more | D |
| Stiffness of a car | force per metre of width F/w = A + B x crush; sedan A = 75.65 kgf/cm (74 kN/m), B = 11.07 kgf/cm2 (1.09 MN/m2); SUV 103.9 / 15.6; van 94.2 / 13.5; pickup 86.4 / 11.7; light car 800-1250 kg 53.2 / 7.1 | S1 |
| Narrow thing (post, trunk up to 0.3 m) | own rule: own speed = 5 mph + (0.964 - 0.0000351 x lb) mph per inch of crush. For 1,320 kg: 2.2 m/s + 15.2 m/s per metre; force = 45 kN + 304 kN per metre. From 19 rigid pole tests, poles 0.20-0.30 m | S2 |
| Between 0.3 m and the full width | stiffness rises in a straight line from the pole's to the wall's | O |
| Motorbike against a car | counts as 0.3 m wide with the car's A and B | O |
| Stiffness of a two-wheeler | 115 kg / (0.022 m per m/s)^2 = 0.24 MN/m. The papers with the barrier tests could not be opened | O |
| Stiffness of a bus | from today's crushOf (0.028 m per m/s): 15 MN/m | O |
| Things that give way (post, tree, stall) | the force stops at what the thing holds, so the vehicle's crush stops there too; the rest goes into bending or breaking the thing, and what is left keeps the vehicle moving | D |

Today: vehicles share half and half by mass (`ownSpeed`), walls take nothing, health uses another formula (sum of speeds, no angle), and a felled post's energy is not taken off the car's damage. Two formulas for one blow is the main fault. The first job is to feed health, dents and rider from E.

### What that gives (own speed in m/s; "today" = ownSpeed as it is)

| Blow | 5 km/h | 20 | 40 | 60 | Today at 60 |
|---|---|---|---|---|---|
| Car against car, each | 0.7 | 2.7 | 5.5 | 8.2 | 8.3 |
| Car into bus: car / bus | 1.2 / 0.1 | 5.0 / 0.5 | 9.9 / 1.1 | 14.9 / 1.6 | 11.2 / 3.7 |
| Motorbike with rider into standing car: bike / car | 1.0 / 0.3 | 3.9 / 1.2 | 7.8 / 2.5 | 11.8 / 3.7 | 11.1 / 4.1 |
| Car into standing motorbike: car / bike | 0.3 / 1.0 | 1.0 / 4.0 | 2.0 / 8.0 | 3.0 / 12.0 | 3.3 / 11.3 |
| Bus into motorbike: bus / bike | 0 / 1.4 | 0.1 / 5.4 | 0.1 / 10.8 | 0.2 / 16.3 | 1.1 / 11.7 |

So today's rule is good for like against like and too kind to the small one against a bus. Every pair at 5 km/h stays under 2 m/s, the lowest limit in hurt.json: at most a scratch.

Crush of a 1,320 kg sedan into a wall by S1: 0.33 m at 50 km/h, 0.40 m at 60. Today's crushOf gives 0.45 m (its cap) at 50. Proposal: 0.028 m per m/s above 2.2 m/s (S1: 8 km/h without lasting crush) instead of 0.042 above 1.8.

Into a rigid post (S2) the same sedan is pushed in 0.22 m at 20 km/h, 0.40 at 30, 0.59 at 40, 0.77 at 50. Second witness (S9): five Ford Festivas into a rigid pole at about 33 km/h kept 0.39-0.42 m; the S2 rule for that weight gives 0.42 m at 32 km/h. The published 0.77 m is still deep; S2's authors' cars are from before about 1992, and S2 itself says newer ones crush less. I keep it and take no [O] engine stop on top: the tests have an engine in them.

## 2. Step 1 classes

### Vehicles (material: steel, painted plastic, glass)

| Item | Today | Missing | Threshold (own speed, m/s) | Mark |
|---|---|---|---|---|
| Whole vehicle | one health; 60 / 30 / 10 % left = white smoke, black smoke, fire | state per part; health from E | health taken = own speed^2 x k, k set so that 17 m/s in one blow (car) or 15 (two-wheeler) ends at fire; under 2 m/s nothing | O |
| Dents | up to 6 places, by energy | parts by name, scratch below a dent | hurt.json `dent`; scratch from 0.6 | T/O |
| Bumper | off at 8 | loose | 2 / 5 / 8. IIHS tests bumpers at 8 km/h (2.2 m/s) and calls dents up to 1 cm there cosmetic | S3 for the 2, O |
| Lamps | broken at 3; a second, random rule in damage.js | drop the random one; loose, off | 3 / 5 / 7; a broken lamp gives no light | O |
| Mirror, plate, glass | mirror 3, plate 5, side glass 3.5 / 5.5, windscreen 4.5 / 13 | nothing in rule | as hurt.json | T |
| Bonnet, boot, doors, wings | drawn dented only | loose, open, off | hurt.json (bonnet 4 / 8 / 16). Open bonnet: covers part of the view; above 60 km/h it tears off | O |
| Engine, radiator | speed scale by health (0.8 / 0.55 / 0.4), random stalls | only blows at the engine's end count | from 8: power x 0.8; from 11: smoke, x 0.55, stalls; from 17: stands | O |
| Steering | random pull, up to 0.18, either side | pull toward the wheel that was hit | bent rim: 0.05; burst tyre: 0.12 front, 0.05 rear, always to its own side; top speed 40 km/h; that wheel's grip x 0.4 | O |
| Tyre, rim | nothing | burst, bent | by a blow: hurt.json wheel 6 / 12 / 18. By a kerb: see kerbs | O |
| Two-wheeler's fork | nothing | stuck, not rideable | 6: pulls 0.08 to the side of the blow; from 11: not rideable, only pushed, and it stays so (time does not repair what somebody rode); B (call the bicycle) and other vehicles stay open to the player. Rim 5: wobble, grows with speed; 10: at most 15 km/h | O |
| Brakes | nothing | weaker | a wheel that hangs loose does not brake: its share of the braking is gone | D |
| Overturned | health to 8 %, always burns, explodes after 4 s | scrape, glass, mirrors on the side it lies on | no fire from overturning alone. Energy of the fall and the slide goes through the same rule | order |
| Fire | from health only, 4 s to the explosion | point of the blow | smoke / fire / explosion from ONE blow at engine or tank: car 11 / 17 / 22, two-wheeler 10 / 15 / 20 (hurt.json); fire from health burns 40 s before the explosion: 10 s smoke, 15 s small flames, 15 s large ones; bystanders leave at the smoke | order for 40 s, O |
| Rider thrown | sum of speeds against bailSpeed, or braking | the vehicle's change of speed | same bailSpeed values, compared with the change of speed from `collide` | O |
| Other traffic | becomes a loose body, stays until the rewind | drives on damaged or stops by itself; knocked over, its own people lift it and ride on as damaged as it is (see "Who repairs") | under 5: drives on; 5 to 11: pulls over at the kerb, hazard lights; above, or tyre or fork gone: stands with hazard lights, traffic goes round as the law allows (traffic agent's pass.js) | O |
| Rewind | position and dents, always back to whole | part states, tyre, steering, fire timer; back to the state before the blow | equal to the state before the blow field by field, never better (see "Who repairs") | order |

Real rarity of fire [S5]: 2.42 % of the cars in FATAL crashes in the USA burned (1979-1992: 6,854 of 283,598). No share by speed is published there. The game's 17 m/s (61 km/h into a wall) is generous on purpose.

### Posts (steel, concrete, wood)

| Post | Holds at bumper height | Energy to lie flat | Mark |
|---|---|---|---|
| Sign, tube 60 x 3 mm | 5 kN | 4 kJ | D from yield 235 MPa and Mp = s x t x D^2 |
| Sign, 90 x 3 mm | 11 kN | 9 kJ | D |
| Lamp post, 168 x 4 mm at the foot | 53 kN | 42 kJ | D; today's single value is 45 kN |
| Mast, 220 x 6 mm | 136 kN | 107 kJ | D |
| Concrete power pole | 120 kN | 5 kJ, breaks at once, hangs in its wires | O: the load table of TCVN 5847:2016 was not readable |

Today: every post holds 45 kN, whatever it is; it stands or it falls.
Missing: size and material per post, bending by degrees, the vehicle's damage limited by it.
Rule: angle = energy left for the post / Mp. Under 5 degrees nothing is seen; to 60 bent; beyond that it lies or breaks off.
Sedan of 1,320 kg against them [D from S2]; what is bent takes its share from the vehicle:

| Post | At 20 km/h | Down from about | At 50 km/h | The car itself then |
|---|---|---|---|---|
| Sign 60 x 3 | down | 9 km/h | down, car goes on at 49 | scratch |
| Lamp post | bent 34 degrees, car stops | 30 km/h | down, car goes on at 40 | 0.03 m, 2.7 m/s own speed |
| Mast | stands, car stops | 52 km/h | bent about 80 degrees, car stops | 0.30 m, 6.8 m/s |
| Concrete pole | stands, car stops | 24 km/h | broken, car goes on at 44 | 0.25 m, 6 m/s |
| Rigid | stands | never | stands | 0.77 m |

### Trees (wood)

Bending strength 40 MPa [T], struck at 0.5 m.

| Trunk | Holds | Sedan breaks it from about |
|---|---|---|
| 10 cm | 8 kN | 6 km/h |
| 15 cm | 27 kN | 8 km/h |
| 20 cm | 63 kN | 14 km/h |
| 25 cm | 123 kN | 24 km/h |
| 30 cm | 212 kN | 40 km/h |
| 40 cm | 503 kN | 78 km/h |
| 60 cm | 1,700 kN | never |

Accepted for thin trees: first a lean of 5 degrees, and at least 2 kJ per 10 cm of trunk before it breaks [O]; both are in the numbers above.

Today: same strength, but the car's force comes from "1 MN/m per 1,200 kg", which is about 1.6 times too stiff for a narrow trunk: a 40 cm tree falls at about 48 km/h. With S2 it stands there.
Missing: leaning (from 60 % of what it holds, up to 8 degrees [O]), a bough down (blow in the crown, or own force from 80 % [O]), crowns that slow vehicles and falling bodies.

### Street things (stools, tables, bins, stalls, boards, cones, pots)

| Today | Missing | Threshold | Mark |
|---|---|---|---|
| kg and a speed from which it gives way (knock.js THINGS); clay breaks; bodies push and fall (physics.json kinds) | dented, cracked, broken by degrees; goods fall from a stall before it breaks; its energy taken off the vehicle | own speed of the THING: 1.5 dented, 3 loose parts, 5 broken (hurt.json street.small); clay and glass break at 3 already | O |

### Kerbs

| Today | Missing | Threshold | Mark |
|---|---|---|---|
| a two-wheeler falls at a kerb over 7 cm, flatter than 25 degrees, faster than 3 m/s (ride.js); cars feel only the height | jolt, tyre, rim, tipping | speed ACROSS the kerb. Car tyre 205/55 R16 at 30 degrees: burst at 30 km/h on a 9 cm kerb, at 20 on 11 cm = 4.2 and 2.8 m/s across. Low 245/35 R20 at 60 degrees, kerb 5-9 cm: bulge at 18, burst from 20 km/h = 4.8 across; another assembly with a rim extender: rim bent for good from 42 km/h = 10 m/s across. Game: burst from 4.5 at up to 9 cm, 3 above; rim bent from 8 [O between them]. Tall tyres of pickups and vans x 1.3 [O]. Bus and truck: x 1.5 [O]. Two-wheeler square on: rim bent from 6 m/s [O] | S4, O |

A kerb blow on one side lifts that side; tipping by the lever arm that stands in the vehicle's data, no own number.

### People

A person is moved by the push (kg x m/s), not by energy: that is mechanics (momentum), and accepted. So the measure is the change of their own speed, dv = push / their mass.

| Change of speed | Adult 1.70 m | Child 1.20 m | Reaction | Mark |
|---|---|---|---|---|
| under | 0.4 | 0.3 | sways | rule of balance S8 (place + speed / own frequency must stay over the feet), foot and step lengths O |
| to | 1.4 | 1.2 | staggers, one or two steps | D |
| to | 4 | 4 | falls, gets up in 2 to 3 s | O |
| over | 4 | 4 | thrown, lies stunned 4 to 6 s, limps 10 s, dust on the clothes | O |

In the game: mass by body, one table for all places (social/weight.js); people sway, stagger, fall or fly by the change of their speed, brush off the dust and limp (social/bubble.js).
The mass: adults 22 x height^2 kg, children under 1.4 m 16 x height^2 (1.70 m = 64, 1.20 m = 23) [O, usual body mass indices]; an old person loses balance a little earlier (x 0.8, a matter of the body) [O]; no other difference between people.
Nobody bleeds, nobody keeps a harm, nobody is rewound: they get up.

### Animals

| Today | Missing | Threshold | Mark |
|---|---|---|---|
| shy away and run (startle.js), stand as solid things in the traffic's way; no reaction to a blow | body and mass, stagger, fall, get up, run off | dv as for people, legs' length instead; four legs hold twice as much [O]. Buffalo 450 kg, cow 300, pig 90, dog 15, chicken 2, scaled by length^3 | O |

A buffalo weighs enough to dent a car: it goes through the same rule as a soft thing 0.6 m wide.

## 3. Step 2 classes (only the data, so that streets and houses carry it from now on)

Heritage, temples, buildings of the state: nothing breaks, the blow bounces off. Today `never.broken` stands in physics.json but no code reads it. From step 1 on the code reads the scene key `kept`: {b, ms: row numbers of buildings and buildings_ms, as steps like `google`; ground: outlines in metres, everything with its middle inside is kept}. No names or kinds in it. Key missing = old data: the landmarks list of the scene stands in. A kept thing holds whatever the force, takes no mark, and the vehicle takes all the energy.

| Class | Today | Missing | Fields the data must carry | First thresholds |
|---|---|---|---|---|
| House, wall | a plain block's wall gets a hole (below); measured fronts stop everything | cracks to be seen, a storey gives way | per wall: `material`, `thickness` m, `bears`, `cut` (brick / slab / sheet / shards / planks); per house: `storeys`, `kept` | tension brick 0.3, concrete 3 MPa [T]; a 0.11 m wall: hole from about 20 kJ per m2 of blow, a 0.22 m wall 60 [O]. A car at 50 km/h brings 127 kJ |
| Shutter, shop glass | on measured streets a pane goes to pieces and one steps through its frame into the shop; a shutter is dented and torn (`measured/shopfront.js`) | walk through a torn shutter | `material`, `cut`, what it hangs on | hurt.json shutter 2 / 6 / 10; glass 8 J/m2 [T] |
| Road | nothing | cracks, crater | `material` asphalt, `thickness` 0.07 | superhero only: crack 50 kJ, crater 300 [O] |
| Pavement | height only | slabs lift | `material`, slab size, `thickness` 0.03-0.06 | lift 5 kJ per slab, break 1 kJ [O] |
| Soil, sand | nothing | rut, crater, dust | `material` soil or sand, wet or dry | crater width about the cube root of E: 1 m at 10 kJ in sand [O] |
| Water | rings, small splash by speed | splash, wave by energy; soaked things | `material`, `depth` where measured | height of splash = v^2 / 2g x 0.3, at most 6 m [O] |

### The hole in a plain block's wall (`physics/breach.js`, numbers in physics.json `breach`)

Area = energy of the blow / strength of the wall, 1 wide to 1.25 high, at most 7 x 6 m and never past the house's own wall (0.3 m from its corners). Under 0.25 m2 it is only a crack. A blow on or through a hole makes it larger. A vehicle gives the wall 15 % of its energy [O]; it stops there all the same.
The wall's class is guessed, nobody measured one: up to 14 m high and 250 m2 of ground = 0.11 m of brick (20 kJ/m2), larger = 0.22 m (60 kJ/m2) [O].

| Blow | Energy on the wall | 0.11 m wall, w x h | 0.22 m wall |
|---|---|---|---|
| Motorbike, 50 km/h | 3 kJ | crack | crack |
| Car 1,400 kg, 30 km/h | 7 kJ | 0.6 x 0.8 m | crack |
| Car, 50 km/h | 20 kJ | 1.0 x 1.3 m | 0.6 x 0.7 m |
| Car, 90 km/h | 66 kJ | 1.8 x 2.3 m | 1.0 x 1.3 m |
| Bus 11 t, 50 km/h | 159 kJ | 2.8 x 3.5 m | 1.6 x 2.0 m |
| Hero's lightest punch | 12 kJ | 0.8 x 1.0 m | crack |
| Hero, 60 kJ | 60 kJ | 1.7 x 2.2 m | 1.0 x 1.3 m |
| Hero, 150 kJ | 150 kJ | 2.7 x 3.4 m | 1.6 x 2.0 m |
| Hero flies into it at full speed | 600 kJ | 6.2 x 6.0 m | 3.2 x 4.0 m |
| Hero's hardest punch | 900 kJ | 7.0 x 6.0 m | 3.9 x 4.8 m |

Nothing breaks: what is `kept`, measured fronts, glass towers, houses on posts, and any house while the list of what is kept is not loaded. At most 8 holes and 200 pieces at once (and up to 150 small bits a hole, which are only drawn); a ninth blow only cracks, as does a blow too weak for a hole. The hole stays open while somebody is inside.

physics.json `materials` has asphalt, soil, sand, mud and water since 2026.12.8, each with its state and how it gives way (section "Materials").

### Materials (`core/rules/material.js`, numbers in physics.json `materials`)

`fail(M, J, A, t)`: a blow of J on A m2 of material M, t m thick, gives the way it fails and a degree 0 to 1. Up to `holds` J/m2 no mark stays, from `through` on it is through; twice as thick holds three times as much (the two walls above). What shatters is broken at any degree; what springs back keeps nothing until it is through; a body has no `through`, so nobody is ever wounded.

`meets(a, b, sa, sb)`: solid.js answers first. What blocks or is pushed there stays so. Only where it lets something pass does the state say how: soft bends aside, granular sinks in partly, liquid passes with drag and lift, gas passes and swirls.

Used today: a wall's strength is brick's `through` at 0.11 and 0.22 m, posts bend at steel's `yield`, trunks break at wood's `strength` (all three as before to the last digit). A clay pot shatters when its own weight at the speed of the blow is over ceramic's `holds` on its wall: 14 kg from 3.3 m/s, 28 kg from 3.7, 60 kg from 3.8 (it was 4.5 for all), struck by a vehicle or on foot. What a blow on foot leaves on a thing is its material's: a plastic stool springs back, a steel table is dented. Vehicles keep the steps of hurt.json: they are own speeds measured in crashes, and no part has an area and a thickness to work them out from.

The shops of the measured streets too: a blow meets 0.1 m2 with a hand, 2.6 m2 with a car. A pane (toughened, 10 mm, estimated) breaks once glass's `holds` at that thickness is passed, a whole pane at a time; its pieces fall on the shop's floor or the footpath. A closed roller shutter (steel, 0.8 mm, estimated) is pushed in by steel's degree, at most 0.35 m, deeper with each blow, and stays bent; from a quarter of the way on its slats part and their ends spring out of the guide (estimated). Both come back with time once it is calm; a shop opens and shuts again only then.

Through a broken pane goes what fits: the player over the plinth and under the bar, the view, what is thrown; inside, the shop's walls and furniture stop them. It is asked like a hole in a wall (`open` and `gap` of `physics/breach.js`), and it stays open while somebody or something is in there. A torn shutter and a shop that stands open without a pane still stop one. Smoke, dust, drops and grit go round walls and whole panes and in where they are broken (`skirt`, `W.shut`); trees, stalls and nets do not hold them up. No net in the streets has a shape of its own yet.

Next, not built:

1. Water: a loose thing in water already floats or sinks by its density (`afloat` in physics/street.js), with one drag for all. Next: drag = 1/2 x density x area x speed^2 with the thing's own area, and lift by the volume under water, in that same function. The swimmer keeps his own rule. Check: the stool of around.test.mjs still floats, a flat table sinks slower than a post.
2. Smoke and dust: the particles near a moving body take part of its speed and turn off to its sides, at most the 4 nearest bodies, in the shader that already moves them. Check: frame time no worse than noise.
3. The asset manager: one row per material with its sliders from min to max and the source beside each, a button that lets a ball fall on a plate of it. It writes physics.json only through the pipeline, never from the page.

## 4. What I would ask to change in hurt.json

1. `tree` and `street.post` in own speed do not work: a post's or tree's strength is a force, set by size and material. Proposal: drop their numbers, keep the names of the steps; the data carry `d` (m), `wall` (m) and `material`.
2. `person` and `animal`: measure = change of speed (table above), fields `height` and `kg`.
3. Vehicles: numbers fit, no change before the first drives.

### Who repairs: people first, time after (owner 2026-12-28)

One ladder, the same whoever struck (the player, the superhero, another vehicle, a tank that blows up). It asks who is there and what they can do, never who did it.

| Whose | What happens | Damage |
|---|---|---|
| Its own people are there and it still runs (below fire) | They get up, walk back, lift it by hand (`people/mount.js`) and ride on. Time does not touch it. At most 4 people lift at once, the others stand by theirs and wait | kept; whole again only when it comes by the next time |
| Its people are afraid (a bang, a fire) | They back off at most 15 m from it (`social/bubble.js` `RIDER_FEAR_M`), look on, and come back when the stimulus has passed | kept |
| The player rode it (borrowed or their own) | It lies where it fell until the player lifts it. Time never moves it and never makes it better. Left alone, a borrowed one is back at its owner's place once nobody looks | kept, there too |
| Nobody's, or its people cannot use it any more (burning, burnt out), and everything that is no vehicle (trees, walls, stalls, the kerb's row) | Time runs back for it once the street is calm: 6 s after a blow, 10 s after the last bang (`rewind.hero`: the hero's blow and a tank alike) | as before the blow, with whatever it had from before; a wreck is whole again |
| It only stands there with a dent | Nothing: no healing in place. What came off it lies in the street until nobody looks | kept |
| The net (a stopgap until passers-by help) | One that lies longer than 30 s in a lane (`rewind.latest`), 90 s beside it (`rewind.kerb`), is stood up where it is | kept |

The player's own bicycle (B): it keeps its damage from call to call as long as it can be ridden. Past riding (fork from 11, wheel off, burnt) nobody repairs it and there is no charge: the wreck lies as the physics left it and is taken away, its pieces with it, once the player does not look at it or is 25 m off, after 30 s at the latest (it fades out within a second, by the dither of the posts and trunks between camera and player: `world/materials.js` `fading`), never while it slides or they are being thrown off it; B takes it away at once and brings a whole one. There is never a second one. The save holds no vehicle (`core/gamestate.js`), so a wreck cannot come back from it. Rule: `drive/blow.js` `spent`, `wreckStays`; `live.js` `callBike`, `mineSpent`.

## 5. Checks

1. Energy before = energy after + taken in by both + friction, within 10 %, for: car-car, car-bus, bike-car, car-post (holds / bends / breaks), car-tree 20 and 40 cm, square and at 20 degrees.
2. Blow to state, scooter and car, at 5, 20, 40, 60 km/h; at 5 nothing worse than a scratch, against posts too.
3. Glancing blow at 60 km/h and 10 degrees: scratches and a mirror, no crush, no fire.
4. Burst left front tyre pulls left, right one right, 20 seeds each; no random number left in the rule.
5. Fork over 11: throttle does nothing, pushing works.
6. Rewind: state after = state before the blow, field by field, fire timer included; a vehicle with an older dent comes home with that dent (`physics/others.test.mjs`).
7. Each check is red with today's rule, or it does not count.
8. A kept post, a kept tree and a stool inside a temple's yard: same blow, no change; the same things outside give way.
9. After a fork blow over 11 the player gets away with B and with a parked vehicle.
10. Nothing in the rule calls a random number: the same blow twice gives the same states.
11. Frame time with 12 damaged vehicles: quiet window.

## 6. Settled

40 s of fire, overturning never burns, a fork over 11 can only be pushed, thin trees lean first, no random number, no difference between people but the body. Still to be found: the load of a concrete power pole, tests of two-wheelers against a wall.

## Sources, all opened and read

- S1 Vehicle Frontal Crush Stiffness Coefficients Trends, Accident Reconstruction Journal, Sept/Oct 2017 (1,944 NHTSA barrier tests), tables 1-5: https://jsheld.com/uploads/Vehicle-Frontal-Crush-Stiffness-Coefficients-Trends.pdf . Averages 1973 to 2014.
- S2 Cofone, Rich, Scott: A Comparison of Equations for Estimating Speed Based on Maximum Static Deformation for Frontal Narrow-Object Impacts: https://www.4n6xprt.com/Equation_Comparison-Frontal_Narrow_Object_Impacts.pdf . The rule used is Nystrom and Kost's (SAE 920605), as quoted there; it was among the best of eight against eight tests. The original paper itself I did not open.
- S3 IIHS low-speed bumper protocol, version V: https://www.IIHS.org/media/97eb5f7e-f18a-41ad-905c-baa930e8933c/8AZ1VA/Ratings/Protocols/archive/test_protocol_bumper_vV_0502.pdf
- S4 Kerb tests in two patents: US 9937749 (205/55 R16, 30 degrees) and US 11504999 (245/35 R20, 60 degrees): https://patents.google.com/patent/US9937749B2/en , https://patents.google.com/patent/US11504999B2/en . Two tyre sizes, no pressures or loads given: an order of size.
- S5 NHTSA report on fires after crashes, 1979-1992, exhibit 21: https://rosap.ntl.bts.gov/view/dot/29785/dot_29785_DS1.pdf
- S8 Only the wording of Hof's rule, from a page of notes on the 2005 paper: https://humon-research-lab.github.io/freemocap_slackline_project/ ; the paper did not load.
- S9 FHWA, Ford Festiva rigid pole tests, table 5: https://rosap.ntl.bts.gov/view/dot/741/dot_741_DS1.pdf (machine-read scan).

Could not be opened, so nothing rests on them any more: the motorcycle barrier tests, FHWA on trees, the pushing tests on people.
