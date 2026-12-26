# Project map and invariants

## Source map

- `src/fashion.ts` — shared garment/fabric/pattern/design definitions, validation, pricing and demand formulas (business logic preserved in v0.3).
- `src/sim.ts`, `src/simulation.ts`, `src/simulation.worker.ts` — game state, immutable actions and Worker simulation with local fallback.
- `src/save.ts` — IndexedDB/localStorage persistence with v1/v2 normalization (schema version 2).
- `src/body.ts` — `bodyFrame()` proportions retuned in v0.3 (1.8 m base); appearance options, labels, defaults.
- `src/character.ts` — procedural skinned character: continuous lofted body/arms/legs, hands, footwear, accessories, hair engine, 10 `AnimationMixer` clips, two-bone arm IK and foot-lock IK, morph-target expression control for the scanned face.
- `src/faceModel.ts` — loads `public/models/facecap.glb` (GLTF + Meshopt + KTX2 via `public/basis/`), normalises it by eye distance and exposes shared geometries, eye centres/radius, mean texture luminance and 52 ARKit blendshape names. Falls back to the procedural head if loading fails.
- `src/cloth.ts` — Verlet/PBD cloth panels (`ClothPanel`) for draped garment parts; pinned rows, constraints, wind, gravity and capsule collisions; `CharacterInstance` steps panels in `update()` for high-LOD characters.
- `public/models/README.md`, `public/basis/` — bundled Face Cap head model and KTX2 transcoder.
- `src/garment-geometry.ts` — loft/ribbon/grid helpers, `deformNeckline` (reprojects lowered vertices onto the garment surface via a radius callback), surface math and geometry counts.
- `src/garments-core.ts` — tailored garment blocks: `addTorso`, `addSleeves`, `addBottoms`, `addSkirt`, drapes, pockets, plackets, buttons/zippers, belts, embroidery, logos and shared caches.
- `src/garments.ts` — 16 builders covering 18 garment categories with layered tailoring details; preserves `BuiltGarment`, `buildGarment`, `attachGarmentParts`, `detachGarment`, `buildStaticGarmentGroup`, `garmentBounds`, `geometryFingerprint`, `designPriceSuggestion`.
- `src/fabrics.ts` — PBR fabric materials, 512 px procedural albedo/weave textures, normal maps and logo material.
- `src/scene.ts` — atelier/boutique/runway 3D scenes sharing the palace-garden world (palace-garden runway courtyard with backstage doorway; open-air palace courtyard atelier with koi moat and cyclorama photo mode; golden-hour palace terrace boutique with koi pond), shared scanned/procedural materials, PMREM environments, portrait/close-up cameras, planar `Reflector` per mode, water/koi/caustics, blossoms/cliffs/waterfalls/particles, single-draw-call audience, cinematic camera, arrow-key model walk, thumbnail renderer (uses non-CSM clones), adaptive quality/context recovery and the shared composer render switch (`stagePostConfigs`).
- `src/effects.ts` — WebGL2 effects toolkit: material-hook pipeline, `CascadedShadows` (three-cascade CSM via `three/addons/csm`), PCSS soft shadows, clearcoat flake shader, steep parallax occlusion mapping, planar reflection hook, `RippleSimulation` + refractive flow-map water shader, volumetric smoke raymarch, leaf translucency/foliage cards, `RunwayPostFX` composer (GTAO, velocity mask per-object motion blur, heat haze, god rays, bloom) with `setStage` switching per scene mode.
- `src/procedural.ts` — deterministic noise and procedural PBR texture sets (rock, bark, wood, roof tiles, moss, pebbles), alpha cards (blossom, grass, ivy, petals, mist, paper lantern, banner, koi) and flow-map generator.
- `src/fx-nature.ts` — volumetric-cloud sky dome + PMREM sky environment with palette presets, wind sway/cloth wave hooks, GPU particle systems, flow-map waterfall material, caustics hook, raymarched SDF statue.
- `src/garden.ts` — shape-grammar palace gate/colonnade/balustrade, SDF + displacement cliffs, space-colonization blossom grove, instanced grass, hanging ivy, banners, koi school (channel/ring modes).
- `src/main.ts` — five-tab UI, compact mobile designer bottom sheets, camera view controls, save/load, service-worker registration.
- `src/style.css` — desktop two-column layout plus mobile bottom-sheet layout at ≤960 px.
- `public/models/facecap.glb`, `public/basis/` — bundled Three.js example face model (Face Cap) and KTX2 transcoder.
- `public/textures/` — Poly Haven CC0 photoscanned PBR maps (`marble_01`, `metal_plate_02`, `granite_tile_02`; diff/nor_gl/rough/disp 1k JPGs) and attribution README used by the runway stage.
- `test/*.ts` — 33 node:test suites.
- `android/` — Capacitor 8.7.2 shell, versionName `0.6.1`, versionCode 9, landscape-only (`sensorLandscape`); `MainActivity` applies system-bar/cutout insets; release signing loads optional local `android/keystore.properties` + `android/keystore/praha-release.jks` (gitignored).
- `docs/`, `artifacts/v0.6.1/`, `graphify-out/` — reports, screenshots, release artifacts and code graph.

## Invariants

- Business logic, save schema and persistence compatibility are preserved: `src/fashion.ts`, `src/sim.ts`, `src/save.ts`, `src/simulation.ts` are untouched by the v0.3 visual rebuild.
- No new npm dependencies were added; stack is TypeScript, Vite 7.3.8, Three.js 0.180.0, Capacitor 8.7.2.
- Every garment is built from the shared `GarmentDesign` via the body frame and attached through `attachGarmentParts`; thumbnails, boutique, runway and simulation read the same design object.
- Three.js is loaded through the lazy `scene-*.js` chunk; entry bundle must not import Three.js directly.
- Face model geometries are shared and must not be disposed per character; owned materials/geometries are disposed through `ownMaterial`/`ownGeometry`.
- Public assets required offline (`models/facecap.glb`, `basis/*`, `textures/*`) live under `public/` and are copied into `dist/` and the Android bundle by Vite/Capacitor.
- Cloth simulation works in character-local rig space; pinned rows are transformed relative to their anchor joint (`jointRelRig * (rest - anchor)`), colliders are rebuilt from joint matrices each frame, and only `lod === 'high'` characters simulate.
- The runway audience is one `InstancedMesh` with custom instanced attributes (`aSkin/aHair/aOutfit/aAnim/aBody`) consumed by the shader patch; keep those attribute names aligned with `scene.ts`.
- All built-in lit materials (`MeshStandardMaterial`/`MeshPhysicalMaterial`) in the main scene must go through `cascadedShadows.applyTo(root)` (`csmify`) whenever characters or garment groups are created, otherwise they would see the CSM cascade lights without the CSM shader branch. Thumbnails run in a separate renderer without CSM and rely on `getNonCSMClone`.
- Material shader patches must be registered with `addShaderHook` (never by overwriting `onBeforeCompile` on a material already in the pipeline); CSM composition is handled by `CascadedShadows.enable`.
- Layer convention: layer 0 = reflected/refracted scene (models, palace, dais, koi, guests), layer 1 = reflection receivers and overlays excluded from `Reflector` and refraction passes (marble floors/decks, water surfaces, sky dome, cliffs, groves, grass, ivy, waterfall sheets, particles). The main camera enables layer 1; each mode swaps the active `Reflector`, water material and `gtaoHidden` list through `RunwayPostFX.setStage`.
- Gait invariant: `applyFootIK` lowers `rig.position.y` by a per-clip crouch so foot-IK targets stay reachable and knees bend; `clipTime` advances with `mixer.timeScale`; move speeds must match the clip's natural stride (walk 0.9 m/s, runway 1.123 m/s) or feet will slide.
- v0.5–v0.6 effects (CSM/PCSS, `Reflector`, ripple simulation, refraction, composer post FX, sky dome/clouds, procedural garden) are WebGL2-only; WebGPU keeps the direct render path. Do not remove the `webglRenderer` guards.
- `lowPowerRendering` (effects.ts) is the mobile profile: keep it free of extra scene passes (GTAO/bloom/refraction), small render targets, lighter shaders and reduced particles; it is detected from the user agent/pointer or overridden with `?lowpower=1|0`.
- Android app is landscape-only (`android:screenOrientation="sensorLandscape"`); keep the landscape-phone CSS rules and MainActivity inset padding in sync with the mobile HUD.

## Verification

```sh
npm test           # 33 tests
npm run typecheck
npm run build
npm run android:sync
cd android && ./gradlew clean assembleDebug assembleRelease --no-daemon   # JDK 21, Build-Tools 36.0.0
```

If you modify character/garment/scene code, reload the dev app (`run_app`) and check the browser for console errors and a clean front/portrait render.
