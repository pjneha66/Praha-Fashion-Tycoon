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
- `src/scene.ts` — atelier/boutique/runway 3D scenes, 360° studio cyclorama, PMREM studio environment, portrait/close-up cameras, luxury runway with single-draw-call shader-animated audience, photographer pit/backstage, cinematic camera, arrow-key model walk, thumbnail renderer, adaptive quality/context recovery.
- `src/main.ts` — five-tab UI, compact mobile designer bottom sheets, camera view controls, save/load, service-worker registration.
- `src/style.css` — desktop two-column layout plus mobile bottom-sheet layout at ≤960 px.
- `public/models/facecap.glb`, `public/basis/` — bundled Three.js example face model (Face Cap) and KTX2 transcoder.
- `test/*.ts` — 33 node:test suites.
- `android/` — Capacitor 8.7.2 shell, versionName `0.4.0`, versionCode 4.
- `docs/`, `artifacts/v0.4.0/`, `graphify-out/` — reports, screenshots, release artifacts and code graph.

## Invariants

- Business logic, save schema and persistence compatibility are preserved: `src/fashion.ts`, `src/sim.ts`, `src/save.ts`, `src/simulation.ts` are untouched by the v0.3 visual rebuild.
- No new npm dependencies were added; stack is TypeScript, Vite 7.3.8, Three.js 0.180.0, Capacitor 8.7.2.
- Every garment is built from the shared `GarmentDesign` via the body frame and attached through `attachGarmentParts`; thumbnails, boutique, runway and simulation read the same design object.
- Three.js is loaded through the lazy `scene-*.js` chunk; entry bundle must not import Three.js directly.
- Face model geometries are shared and must not be disposed per character; owned materials/geometries are disposed through `ownMaterial`/`ownGeometry`.
- Public assets required offline (`models/facecap.glb`, `basis/*`) live under `public/` and are copied into `dist/` and the Android bundle by Vite/Capacitor.
- Cloth simulation works in character-local rig space; pinned rows are transformed relative to their anchor joint (`jointRelRig * (rest - anchor)`), colliders are rebuilt from joint matrices each frame, and only `lod === 'high'` characters simulate.
- The runway audience is one `InstancedMesh` with custom instanced attributes (`aSkin/aHair/aOutfit/aAnim/aBody`) consumed by the shader patch; keep those attribute names aligned with `scene.ts`.

## Verification

```sh
npm test           # 33 tests
npm run typecheck
npm run build
npm run android:sync
cd android && ./gradlew clean assembleDebug assembleRelease --no-daemon   # JDK 21, Build-Tools 36.0.0
```

If you modify character/garment/scene code, reload the dev app (`run_app`) and check the browser for console errors and a clean front/portrait render.
