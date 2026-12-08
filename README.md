<p align="center">
  <img src="docs/logo.svg" alt="GANG OF ME – Rewind Heist" width="900">
</p>

<p align="center">
  <a href="https://ak91hu.github.io/GangOfME/"><img src="https://img.shields.io/badge/%E2%96%B6%20PLAY-in%20your%20browser-2EE6FF?style=for-the-badge&labelColor=070B14" alt="Play in your browser"></a>
  <a href="https://ak91hu.github.io/GangOfME/?demo"><img src="https://img.shields.io/badge/%E2%97%80%E2%97%80%20SHOWCASE-Dock%207-FF4FD8?style=for-the-badge&labelColor=070B14" alt="Showcase"></a>
</p>

<p align="center">
  <a href="https://github.com/ak91hu/GangOfME/actions/workflows/ci.yml"><img src="https://github.com/ak91hu/GangOfME/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/ak91hu/GangOfME/actions/workflows/pages.yml"><img src="https://github.com/ak91hu/GangOfME/actions/workflows/pages.yml/badge.svg" alt="Pages"></a>
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white" alt="Vite">
  <img src="https://img.shields.io/badge/Three.js-PBR%20%C2%B7%20volumetric%20smoke%20%C2%B7%20film%20look-000000?logo=threedotjs&logoColor=white" alt="Three.js">
  <img src="https://img.shields.io/badge/Web%20Audio-128%20BPM%20synthesized-FFB020" alt="Web Audio">
  <img src="https://img.shields.io/badge/tests-22%20passing-3DFF8A?logo=vitest&logoColor=white" alt="Tests">
  <img src="https://img.shields.io/badge/simulation-deterministic%2060%20Hz-2EE6FF" alt="Deterministic">
  <img src="https://img.shields.io/badge/languages-EN%20%7C%20HU-A3FF4F" alt="EN | HU">
  <img src="https://img.shields.io/badge/offline-playable-8FA3C7" alt="Offline">
  <img src="https://img.shields.io/badge/assets-100%25%20procedural-B36BFF" alt="100% procedural assets">
</p>

<h3 align="center">Four of me. One heist.</h3>

<p align="center">
  A top-down time-loop heist shooter. One loop lasts 60 seconds. After every loop you keep, your past self comes back
  as a holographic echo and repeats exactly what you did – while you work alongside it, with it, and <i>sometimes to save it</i>.
  In the fourth loop, four of you pull the job at once.
</p>

<p align="center">
  <img src="docs/teaser.gif" alt="Teaser: the final loop of Dock 7 – four echoes, a self-save, a breach and a helicopter extraction" width="720">
  <br><sub>The final loop of Dock 7 from the built-in showcase (3× speed): the loop III Gunner takes out the sniper who killed the Shade in loop I – a <b>Self-Save</b> – then the loop IV Breacher blows open the vault's side wall and escapes by helicopter.</sub>
</p>

---

## Contents

- [How it works](#how-it-works)
- [Screenshots](#screenshots)
- [Controls](#controls)
- [Mechanics](#mechanics)
- [Scoring](#scoring)
- [Modes and progression](#modes-and-progression)
- [Accessibility](#accessibility)
- [Under the hood](#under-the-hood)
- [Development](#development)
- [Differences from the spec](#differences-from-the-spec)

## How it works

<p align="center"><img src="docs/loops.svg" alt="Four loops, one heist" width="900"></p>

1. **Briefing** – study the map (guards, cameras, loot, exits) and pick a kit, an infiltration point, a gadget and gear.
2. **Take** – you have 60 seconds. Sneak, shoot, and get loot out. If you die: *“This isn't the end. It's the first loop.”*
3. **◀◀ Rewind** – a VHS effect as the tape spins back.
4. **Cutting Room** – a map with every path, a multitrack timeline (death ✕, pickup ◆, extraction ⇥, alarm ⚠) and a playhead you can drag to move the echoes' ghost dots. Then decide: **Keep**, **Retake**, **Lock timeline** or **Undo**.
5. **Next loop** – your past self replays as an echo. If something blocks its path it gets *stuck*: the world reacts physically, so butterfly effects are real.
6. **Timeline Lock** – the loot extracted in the final timeline is what counts. Stamp, rating, gear losses and a shareable replay code.

## Screenshots

Rainy neon-noir 3D, built entirely in code: wet asphalt with mirror-like puddles, sodium street lamps, painted block walls with pipe runs, conduit, junction boxes, extinguishers and signage indoors, corrugated siding with downspouts, meters and AC units outside, concrete jersey barriers, steel-cornered crates, wrapped pallets and workbenches as cover, shipping containers with corner castings, locking bars, stencils and ribbed, dust-bleached roofs, and rotating red beacons once the alarm goes off. The image is graded like 35 mm film: low-lying smoke drifts across the floor and glows in shafts around lamps and muzzle flashes, ambient occlusion grounds every figure and prop, an overhead bay light rims heads and shoulders from behind, and a teal-and-amber grade, lens vignette, edge fringing and 24 fps film grain finish the frame. Steel catwalks along the quay are light galvanized grating with a yellow safety edge toward the water. Wall tops are capped with sheet-metal coping and lit by the bounce off the unseen roof, so every wall reads as raised mass from above, and the partition walls carry open cable trays with bundled cables and sections of galvanized ventilation duct. Fluorescent battens hang over the halls on thin wires, pale housings with a glowing diffuser edge. Glass partitions stand in anodized aluminum frames with a mullion at every pane joint and a frosted safety band; a shot-out pane leaves only the sill and broken glass. The floors are worn: painted lane lines along the walls, oil stains, cracks, scuffs, drain grates and manhole covers, tyre marks and dark, glossy wet patches outside, all flat decals that never look like an obstacle. The crew dresses as one modern military unit: tactical helmet, plate carrier with pouches, elbow and knee pads, camouflaged cargo trousers, combat boots, gloves and a long gun, in field-worn military greens. The kits differ in pattern, gear and weapon:

- **Breacher:** MultiCam, a heavy carrier with breaching charges and a pump shotgun.
- **Shade:** woodland pattern, a hydration pack and a suppressed carbine.
- **Gunner:** olive drab pattern, a ranger-green carrier, high boots and the light machine gun.
- **Tech:** green woodland camouflage head to toe, a face mask, an antenna pack and the arc carbine.

The enemies are an original design: a corporate security force in battle-worn white hard-shell armor (clear-coated plates with scuffs and scorch marks) over a slate-grey undersuit, with red livery stripes, angular pauldrons, a riot helmet with an amber face shield and a helmet camera, and dark combat boots.

The gear is modelled piece by piece: procedural camouflage fabric, plate carriers with laser-cut MOLLE, a triple magazine pouch, an admin pouch, a radio with a whip antenna and PTT cable, a tourniquet and a padded battle belt. FAST helmets carry rails, shock cords, hearing protection, a boom mic and a flipped-up binocular NVG; the enemies wear a riot helmet with a clear face shield. Bodies are built from anatomical shapes, not tubes: thighs, calves, biceps and forearms follow muscle profiles, the trunk tapers from a broad chest to the waist, trousers and sleeves crease at the knees and elbows and blouse over the boots, and hands close their fingers around the grip. Rifle shooters stand bladed, with the support shoulder forward and the elbow bent under the handguard. Every figure also has articulated knee and elbow pads, gloves and lugged boots. Faces are generated from a seed and painted onto the front of the head: skin tone, almond eyes with iris and lids, hair-stroke brows, the nose, the lips, stubble or a full beard, and sometimes a scar. Hooded and face-plated troops show only an eye slot. The four operatives share one face, because the whole crew is the same person; every enemy gets its own face. Near a wall, a soldier raises the weapon to high ready, so the barrel never disappears into the wall. Every shot has a small muzzle flash with a puff of smoke and an ejected brass casing. A short tracer bolt flies to the target. The impact is the brightest point of the shot: a star burst, a shock ring across the wall, sparks, chips and a dust cloud, and the fresh hole glows for a moment. Bullet holes stay on walls and containers until the loop rewinds. Both arms are solved with two-bone IK onto the grip and handguard, so every figure really holds its weapon. The weapons are modeled from real parts: a carbine with a red dot and M-LOK handguard, an integrally suppressed SMG, a pump breaching shotgun with a side saddle, a belt-fed LMG with a box magazine, a bolt-action rifle with a scope, the Tech's arc pistol and a stun baton. Figures stand in a combat stance and are animated procedurally; echoes render through a **hologram shader** (fresnel rim, scanlines, flicker, glitch when stuck). The UI is one tactical design system across menus and HUD: smoked-glass plates with angled corners, hairline edges and cyan corner brackets, Chakra Petch display type and mono figures. The soldier models double as **portraits**: they are rendered offscreen into the main-menu crew lineup, the kit cards (with weapon, ability, passive and stat bars), the enemy intel tiles of the briefing and the HUD roster cards. The combat HUD sits on frosted glass inside thin brushed-gunmetal frames, with the 3D view blurred behind each plate. Bottom left: health and armor as glowing cyan tick bars, with a damage trail that shows the hit just taken (the Breacher's armor bar is the plate that absorbs a hit and recharges; for the other kits the second bar shows dodge charges), plus cargo slots. Bottom right: the weapon widget, with the gun's silhouette and name, a fire-mode icon (pump, auto or arc), the cyclic rate, a cycle bar that also shows the LMG spin-up, and quick-slots for the gadget, the ability and the Time Fracture. Ammo is unlimited in this game, so the counter reads ∞. Top center: a thin translucent compass strip that turns with your aim, with echo pins and an orange objective pin showing its distance. At the mouse: a subtle white reticle that opens up with weapon spread, movement and recoil. The tape counter and the roster cards sit on the same frosted glass. All plates ride on a helmet display with a little inertia, lagging a few pixels behind fast camera moves and shake (off with reduced motion). The menus use the same materials: frosted panels behind a machined gunmetal frame, brushed-metal buttons with a bevel and a grain overlay. The VHS identity stays in the details: a rolling tape counter with spinning reels, a REC light, the Cutting Room timeline and a liquid-light Time Fracture ring. When the frame rate stays low for a few seconds, the renderer lowers its own resolution, then turns off ambient occlusion.

<p align="center"><img src="docs/cast.png" alt="The cast: Breacher, Shade, Gunner and Tech operatives in camouflage, then a guard, a sniper, a riot-shield officer and a rusher in white security armor, and a drone" width="900"><br><sub>The cast, rendered by the model lab (<code>?lab</code>): the four operatives · guard, sniper, shield, rusher, drone.</sub></p>

| Cutting Room | Briefing |
|:--:|:--:|
| <img src="docs/shot-cutting-room.png" alt="Cutting Room" width="430"> | <img src="docs/shot-briefing.png" alt="Briefing" width="430"> |
| **Self-Save** | **Breaching the vault** |
| <img src="docs/shot-selfsave.png" alt="Self-Save" width="430"> | <img src="docs/shot-breach.png" alt="Breach" width="430"> |
| **Four of you at once** | **Results** |
| <img src="docs/shot-final-loop.png" alt="Final loop" width="430"> | <img src="docs/shot-results.png" alt="Results" width="430"> |

## Controls

| Action | Keyboard + mouse | Gamepad | Touch |
|---|---|---|---|
| Move | `WASD` / arrows | left stick | floating left stick |
| Aim / fire | mouse / left button | right stick / `RT` | right fire stick (tap = assisted shot) |
| Dodge (2 charges) | `Space` | `B` | `»` |
| Interact | `E` | `A` | `E` (lights up near loot) |
| Kit ability | `F` | `Y` | `F` |
| Gadget | `Q` | `X` | `Q` |
| Time Fracture (Chronite) | right mouse button / `Shift` | `LT` | `◷` |
| Jump Cut into an echo (final loop) | `1`–`4` | – | double-tap its roster chip |
| Restart loop | hold `R` | hold `Select` | hold `↺` |
| Pause | `Esc` / `P` | `Start` | `II` |
| Show / hide the controls card | `H` | – | – |

An on-screen controls card is shown for the first loop of each session (and throughout the tutorial), and the briefing lists the keys too. With a mouse, the system cursor is replaced by an aim reticle with a dashed aim line from your soldier.

Aim assist (off / weak / normal / strong), auto-fire and left-handed mirroring are in the settings.

## Mechanics

| | |
|---|---|
| **Echo** | A kept loop replays its path and actions (not raw input). If an echo is blocked it *waits*, then catches up at up to 1.5× speed. If an interaction still fails after a 0.2 s grace period, a *miss* (?) is shown. |
| **Self-Save** | If something killed you in an earlier loop and another one of you deals with it first, that echo outlives its own death. +₵300 and a white flash. |
| **Sentinel** | When an echo outlives the end of its recorded path, it holds position and covers the area with 60% accuracy. |
| **Handover** | Another one of you can take the loot an echo is carrying (from a sentinel, too). |
| **Jump Cut** | Once in the final loop, you can take control of any living echo – your previous present becomes a sentinel. |
| **Time Fracture** | Spend Chronite (from kills, pickups and combos) to slow enemy time to a quarter for 2 seconds; the music drops through a low-pass filter. |
| **Alarm** | Triggered by cameras, drones, turrets or loud weapons. Gunfire carries 10 tiles in the open, half as far through one wall, a quarter through two, and not at all through three. Drones need a clear line of sight like everyone else. +12 s: lockdown gates, +16 s: reinforcements. The music switches to a distorted bass. |
| **Kits** | **Breacher** (shotgun, breach charge, heavy loot) · **Shade** (silent SMG, Veil, fast interaction) · **Gunner** (LMG, Shield wall, suppression) · **Tech** (arc pistol with chain lightning, hacks cameras / turrets / gates) |
| **Gadgets** | smoke grenade (breaks line of sight), decoy hologram, EMP, stim |
| **Level** | cover (50%), breachable weak walls, glass, lockdown gates, laser gate + pressure plate, time-windowed helicopter (0:36–0:56), explosive barrels |
| **Enemies** | Guard, Rusher, Sniper (laser aim), Shield (immune from the front), Drone, Turret (its blast when destroyed hurts only enemies), Camera – each with a state marker (`?` suspicious, `!` alert) and a vision cone |

## Scoring

```
total   = (extracted loot + ₵300 × self-saves) × (1 + bonus %)
bonus % = clean job 25% + full crew 20% + 15% per unused loop + style (combo, max 10%)
rating  = total / par:  S ≥ 120% · A ≥ 90% · B ≥ 60% · C
```

Both worked examples from the spec (₵3,565 → C, ₵10,700 → A) are checked by tests.

## Modes and progression

- **Campaign** – 5 districts (Harbor, Downtown, Lab Complex, Casino Tower, Kronos Core): two tutorials (*The Echo*, *Self-Save*), the hand-built **Dock 7**, and seeded procedural contracts per district. Stars for an A rating, a clean job and a full crew (plus platinum).
- **Kronos Depths** – a roguelite run through procedural levels. Before each depth you pick one of three anomalies (fog, armored guard, accelerated time, paradox…), and after it you choose: **cash out or go deeper**. On failure you lose half of the unbanked haul; every 5 depths is a checkpoint.
- **Daily anomaly / Weekly chase** – a level and anomaly seeded from the date, the same for everyone.
- **Practice** (unlimited undo) and **Ironman** (no undo or retake, 1.5× rewards).
- **Base** – Workshop (crafting common / rare / epic items), Echo Lab (longer loops, a fifth loop, a second undo), Intel Room (patrol routes and camera cones on the map), Black Market (selling, Time Pocket), Armory (kit level). No energy, no timers – every upgrade is instant.
- **Replays** – a share code holds only the inputs (4 bytes per tick, RLE + base64); the game re-simulates and verifies it before playing.
- **Showcase** – the designer reference solution of Dock 7 played by the autopilot, with a director camera (`?demo`).

## Accessibility

Color-blind modes (deuteranopia, protanopia, tritanopia) and **shape-coded echoes** (▲ ■ ◆ ●) · reduced motion and reduced flashing · screen-shake slider · damage numbers on/off · text size · high contrast · left-handed mirroring · aim assist and auto-fire · slower enemies option in the campaign · vibration in three strengths · full EN/HU localization, every string by id, no hard-coded UI text.

## Under the hood

```
src/
├─ core/                 deterministic simulation – no DOM, also runs in Node
│  ├─ fixed.ts           Q16.16 fixed point, 4096-entry sine table, integer atan2/isqrt, PCG32, counter-based hash RNG
│  ├─ map.ts             tiles, collision, line of sight, ray casts, A* pathfinding
│  ├─ world.ts           60 Hz simulation: echoes, enemy AI on a quarter-tick time scale, alarm chain, loot, FNV-1a state hash
│  ├─ raid.ts            Keep / Retake / Undo / Timeline Lock, scoring, replay file and share code, re-simulation
│  ├─ level.ts · procgen.ts   hand-built levels and the modular procedural generator
│  ├─ bot.ts · plans.ts  autopilot and designer reference solutions (golden replays, showcase, teaser)
│  └─ balance.json       every tunable number in one place
├─ game/                 browser client
│  ├─ gfx/scene3d.ts     Three.js: perspective 58° top-down camera, level geometry from the grid, PBR + shadows, light bloom,
│  │                     ACES tone mapping, rain, alarm beacons, ray-cast vision cones, VFX, VHS rewind / fracture post shader
│  ├─ gfx/outline.ts     depth-based scene pass: ambient occlusion, soft contours, low-lying volumetric smoke lit by lamps and gunfire
│  ├─ gfx/soldier.ts     procedural soldiers: camouflage uniforms, plate carriers and pouches, white hard-shell security armor, helmets, IK arms
│  ├─ gfx/face.ts        seeded procedural faces (skin, eyes, brows, nose, lips, stubble / beard, scars, balaclava)
│  ├─ gfx/weapons.ts     procedural firearms from real parts (carbine, SMG, shotgun, LMG, pistol, sniper rifle, baton)
│  ├─ gfx/props.ts       wall fixtures, cover pieces (barriers, crates, pallets, workbenches), container hardware
│  ├─ gfx/decor.ts       flat floor decals from one cached atlas: lane paint, stains, cracks, drains, manholes, puddles
│  ├─ gfx/walltop.ts     cable trays and ventilation ducts along the partition wall tops
│  ├─ gfx/common.ts      shared materials, rounded / extruded geometry, two-bone IK, mesh merging, hologram shader
│  ├─ gfx/lab.ts         model lab (`?lab`, `?lab=top`, `?lab=faces`): studio lineup of every character model, face close-ups
│  ├─ gfx/models.ts      operative / enemy factories, drones, turrets, loot, helicopter; walk/stance/death animation
│  ├─ gfx/textures.ts    procedural PBR maps: concrete, wet asphalt, block walls, siding, ripstop, painted metal, wood, decals
│  ├─ gfx/ui2d.ts        canvas HUD kit: angled glass plates, keycaps, portrait roster cards, rolling counter, liquid ring
│  ├─ gfx/portrait.ts    offscreen renders of the soldier models for menu, kit cards, intel and HUD
│  ├─ hud.ts             VHS counter housing, compass strip, frosted loot / vitals / weapon plates, cassette roster, pills, off-screen markers, dynamic reticle
│  ├─ audio.ts           Web Audio: adaptive 128 BPM music (a new layer per echo, alarm distortion, riser in the last 4 bars) and SFX
│  ├─ input.ts           keyboard/mouse, gamepad, two-thumb touch, aim assist
│  ├─ app.ts             screens and the game loop;  minimap.ts · session.ts · catalog.ts · save.ts · i18n.ts
└─ main.ts
```

- **Determinism:** integer math only, a fixed iteration order, and randomness from a hash of the world seed and entity/tick ids. The same input always produces the same timeline, so butterfly effects are physical, not random.
- **Golden replay tests:** the hash sequences of the three reference solutions are committed (`tests/golden/golden.json`). If a balance change breaks the solvability of a level, CI fails.
- **Size:** ~890 kB of JS (~250 kB gzipped) including Three.js; every texture, model and sound is generated at startup, fonts are self-hosted.

## Development

```bash
npm install
npm run dev            # dev server
npm test               # 22 tests: fixed point, scoring, replays, golden replays, procgen, noise through walls
npm run build          # type check + production build (dist/)
npm run golden:update  # regenerate golden replay hashes (after an intentional balance change)

# README media (needs Chrome and a running vite preview)
npm run build && npm run preview &
npm run capture:shots  # docs/shot-*.png
npm run capture:gif    # docs/teaser.gif – the showcase stepped frame by frame
npm run smoke          # end-to-end test with real keyboard input
```

Helper scripts: `npx tsx scripts/sim.ts dokk7` (headless simulation), `scripts/events.ts` (timeline events), `scripts/gen.ts <seed> <depth>` (a procedural level as ASCII). Visual checks: `node scripts/look.mjs <loop> <tick> out.png [en|hu] [w] [h]` jumps the showcase to a moment and screenshots the 3D view; `scripts/probe.mjs` evaluates an expression in the running game; `?lab` opens the model lab. Automated runs (the showcase, the menu backdrop, the teaser) use a closer camera so the models read.

## Differences from the spec

The spec calls for a Godot 4 / C++ / Blender toolchain; this implementation is a **browser prototype** (TypeScript + Three.js), so it runs on any device without installing anything. The simulation core follows the same principles (fixed 60 Hz, fixed point, deterministic RNG, 4-byte input frames, verification by re-simulation), so it can be ported.

Not included (yet):
- online services: leaderboards, server-side replay verification, cloud saves (replay verification runs locally);
- the Vault Golem boss and the district-specific mechanics (Timekeepers, elevators, accelerated time zones) – districts 2–5 are made of seeded procedural contracts;
- authored 3D assets – models, textures and animation are generated in code (procedural meshes and canvas PBR maps), not modeled in Blender;
- recorded audio – all music and sound is synthesized in code (Web Audio).

---

<p align="center"><sub>Fonts: Chakra Petch, Inter, JetBrains Mono (SIL Open Font License 1.1) · graphics and audio generated in code</sub></p>
