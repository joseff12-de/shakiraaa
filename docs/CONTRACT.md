# SMALL HOURS — build contract

Toy cars race across real tabletops at night while the house sleeps. Photoreal macro world (CC0 photoscans, Cycles-baked
light, shallow depth of field), die-cast/tin toy cars, road marked out with masking tape by a child.
Three tables, three small hours: **01:20 workbench · 03:40 kitchen · 05:55 study**.

Bar: must look like a current commercial release, not a tech demo. No primitive-looking stand-ins, no neon-gradient UI,
no emoji, no placeholder text. Browser game: Three.js r187 (WebGL2) + TypeScript + Vite, `base: './'`.

## Units / conventions
- 1 u = 10 cm. Y up. Table top is y = 0, table centred on the origin, `table.w` along X, `table.d` along Z. Types: `src/types.ts` (the source of truth — do not change it without telling `main`).
- Car length ≈ 0.62 u, width ≈ 0.28–0.32 u. Road width ≈ 1.7 u. Tables ≈ 30 × 16 u. Top speed ≈ 5.5 u/s, boost ≈ 7.5 u/s. Lap ≈ 20–28 s.
- Yaw 0 = facing +Z; forward = (sin yaw, cos yaw). `rotY` in data is degrees with the same convention (three.js `rotation.y`).
- Props: `public/assets/props/<id>.glb` already in units, origin = base centre; sizes/hulls in `manifest.json`.
- Surfaces: `public/assets/surfaces/<name>/{diff,nor,rough|arm}.webp` (arm = AO/rough/metal).
- Raw CC0 downloads live outside the repo in `/home/murmur/ph/{raw,tex,hdri}`; downloader `/home/murmur/phtools/dl.py` shows the Poly Haven API usage.

## Car GLB (`public/assets/cars/<id>.glb`)
Root node at ground centre, +Z forward, y=0 = tyre contact. Nodes: `body` (everything not a wheel), `wheel_FL/FR/RL/RR` (origin at hub, axle = local X; L = +X side).
Material names: `paint` (base colour is neutral so the game can multiply `paint` hex; clearcoat added in game), `chrome`, `rubber`, `glass`, `headlight`, `taillight`, others free.
Empty nodes: `exhaust_L`, `exhaust_R` (or `exhaust`), `head_L/R`, `tail_L/R`. ≤ 45k tris, textures ≤ 1024² (hero maps 2048² ok) WebP, ≤ 1.8 MB.

## Lighting model
- `lights.key` is the only realtime shadowed light. Its **direct** part is realtime; its bounce, plus all `fills` (direct + bounce) and the env HDRI, are **baked**.
- Bake output (`public/assets/baked/<track>/`): `table.webp`-style lightmap for the table top (UV: u = (x + w/2)/w, v = (z + d/2)/d, v=0 at z=-d/2, image row 0 = v 0) and `props.bin` + `bake.json` with per-vertex irradiance per prop placement (order = `def.props`), RGB, encoding documented in `bake.json`. Value = irradiance/π in linear light, i.e. outgoing radiance for a white diffuse surface.
- In game static materials use: baked diffuse + realtime key diffuse/spec + env specular occluded by baked luminance. Cars/debris use the table lightmap beneath them as their ambient probe.
- Units: scene-linear, three.js. `spot`/`point` intensity in candela with distances in u; `sun` intensity in lux-like three units; `area` intensity = radiance (three RectAreaLight). `tools/bake.py` does the Cycles conversion; one table is authoritative for both.

## Module interfaces
```ts
// src/gfx/stage.ts      (render agent)
export class Stage { constructor(canvas: HTMLCanvasElement, quality: Quality)
  readonly renderer; readonly scene; readonly camera: PerspectiveCamera; readonly dynamicRoot: THREE.Group;
  loadTrack(def: TrackDef, manifest: PropManifest, onProgress?: (p: number) => void): Promise<void>; // replaces the previous track
  makeDynamicMaterial(m: THREE.Material): THREE.Material; // patch car/debris materials (light probe, clearcoat etc.)
  ambientAt(x: number, z: number): THREE.Color;
  setFocus(point: THREE.Vector3, strength: number): void; // DOF focus target, 0..1
  setQuality(q: Quality): void; resize(): void; render(dt: number): void; fx: { boost: number; shake: number; fade: number } }
// src/gfx/cars.ts + src/gfx/vfx.ts (vfx agent)
export class CarViews { constructor(stage: Stage); preload(ids: string[], onProgress?): Promise<void>; setRace(race: Race): void; update(race: Race, dt: number): void;
  showcase(carId: string, color: string, pos: V3, yaw: number): Promise<void>; clear(): void }
export class Vfx { constructor(stage: Stage); setRace(race: Race): void; onEvent(e: GameEvent, race: Race): void; update(race: Race, dt: number): void; clear(): void }
// src/gfx/chaseCam.ts   (main)
// src/sim/race.ts       (sim agent)
export async function createRace(def: TrackDef, manifest: PropManifest, opts: RaceOptions): Promise<Race>;
export function encodeGhost(g: GhostData): string; export function decodeGhost(s: string): GhostData | null; // URL-safe, < 2 KB
export class Input { state: InputState; attach(el: HTMLElement): void; touch: Partial<InputState>; ... } // src/sim/input.ts, keyboard + gamepad + touch merge
// src/ui/ui.ts          (ui agent)
export interface UiCallbacks { start(o: { track: TrackId; carId: string; color: string; mode: Mode; difficulty: 0|1|2; ghost?: GhostData|null }): void; pause(): void; resume(): void; restart(): void; quit(): void;
  previewCar(carId: string, color: string): void; previewTrack(id: TrackId): void; settings(s: Settings): void; sfx(k: 'hover'|'click'|'back'|'start'|'locked'|'medal'|'unlock'): void; share(): Promise<string|null>; touch(i: Partial<InputState>): void }
export class UI { constructor(root: HTMLElement, tracks: TrackDef[], cars: CarSpec[], save: SaveData, cb: UiCallbacks);
  screen(name: 'loading'|'title'|'track'|'garage'|'race'|'pause'|'results', data?: any): void; loading(p: number, label?: string): void; hud(race: Race, dt: number): void; onEvent(e: GameEvent, race: Race): void; challenge(g: GhostData|null): void }
// src/audio/audio.ts    (audio agent)
export class AudioSys { unlock(): Promise<void>; setVolumes(music: number, sfx: number): void; music(id: string | null): void; setRace(race: Race | null): void;
  update(race: Race, listener: { x: number; y: number; z: number; yaw: number }, dt: number): void; onEvent(e: GameEvent, race: Race): void; ui(k: string): void; pause(on: boolean): void }
```

## Working rules
- Everyone works in the same working tree. Touch only the files you own. Do **not** run git commands that change state; `main` commits. Don't edit `package.json` — tell `main` if you need a dependency.
- 8 GB RAM is shared: run every Blender render/bake via `tools/heavy.sh blender …` and every Chromium via `tools/heavy.sh chrome …`. No GPU: Chromium needs `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`; keep test viewports small (≤ 960×540).
- Never run servers on 5173/4173 (main uses them); pick another port and stop it when done. No background processes left behind.
- Speed matters: the wall-clock budget is ~15 minutes per agent. Get a complete working version first, then look at it, then polish the worst thing. Look at your own renders critically before reporting.
- Scratch files go to `/home/murmur/scratch/<agent>/`. Preview images worth keeping: `art/previews/`.
- Credits: append every third-party asset you ship (name, author, URL, licence) to `docs/credits/<agent>.md`. Only CC0 / public domain / OFL fonts.
