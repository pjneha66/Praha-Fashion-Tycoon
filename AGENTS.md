# Project map and invariants

Use `graphify-out/graph.json` from this folder (`graphify query ...`) to trace definitions and callers before broad changes. Regenerate it after source changes with `graphify update . --force`.

## Source map

- `src/fashion.ts` — pure shared domain model: 18 `GARMENTS`, 13 `FABRICS`, 10 `PATTERNS`, `GarmentDesign`, validation/normalization, BOM/cost/price/demand/return/runway formulas. No Three.js imports.
- `src/sim.ts` — deterministic immutable business simulation, save validation (`validSave`) and legacy normalization (`normalizeSave`, `migrateSave`). All economy transitions live here.
- `src/save.ts` — IndexedDB primary/localStorage fallback persistence; migrates v1 and legacy v2 saves; retains legacy entries.
- `src/simulation.ts`, `src/simulation.worker.ts` — Worker runner and entry; local fallback when Worker creation/response fails.
- `src/body.ts` — body proportions, `CharacterAppearance`, hairstyles, skin/hair/eye palettes, footwear, accessories, animation clip ids, seeded appearance generator.
- `src/garment-geometry.ts` — reusable procedural geometry primitives (loft, limb tubes, ribbons, extrusions, lathe, polylines, neckline deformation, normals, UVs).
- `src/fabrics.ts` — cache and procedural PBR fabrics, pattern canvas textures, procedural normal maps, logo textures.
- `src/garments-core.ts` — build context, torso shell/necklines/collars, articulated sleeves, trousers/jeans/shorts, skirts, decorations, embroidery, belt/pockets/logos, shared hardware geometry/material caches.
- `src/garments.ts` — 18 garment-category builders, anchor mounting (`attachGarmentParts`), static garment display groups, bounds/fingerprint helpers.
- `src/character.ts` — procedural rigged character (`createCharacter`), `SkinnedMesh` torso, face/hair/hands/footwear/accessories, animation clips + `AnimationMixer`, expressions, two-bone IK, outfit/base-layer management.
- `src/scene.ts` — lazy-loaded Three.js engine: atelier/boutique/runway modes, thumbnail renderer, WebGPU→WebGL2 renderer creation, lighting/backgrounds, adaptive quality/battery saving, context recovery, dispose.
- `src/main.ts`, `src/style.css` — application shell, designer/collections/business/runway/reports UI, local thumbnail hydration, history/native back hook, runtime settings.
- `public/service-worker.js` — production offline cache; registered only by `src/main.ts` in production builds when `serviceWorker` exists. Cache app-shell/on-demand same-origin GETs and offline navigation fallback.
- `android/` — Capacitor Android scaffold; `android/app/src/main/java/com/praha/fashiontycoon/MainActivity.java` handles native back via `window.__prahaHandleBack`; app version 0.2.0 (code 2), buildTools 36.0.0.
- `test/` — Node test suites for simulation, saves, Worker runner, fashion formulas, garment geometry, fabric materials, character rig/animation/IK/expressions and business integration (33 tests total).
- `docs/` — screenshots plus `TEST_REPORT.md`, `PERFORMANCE.md`, `RELEASE_NOTES_v0.2.0.md`; `CHANGELOG.md` at repo root; verified APK artifacts and checksums under `artifacts/v0.2.0/`.

## Invariants

- Keep economic transitions in `sim.ts`; retain immutable `apply` behavior and version-2 save compatibility. Saves are untrusted input; normalize legacy v1/v2 data and keep the legacy v1 localStorage entry intact.
- Design attributes must remain shared across studio, factory, boutique/catalogue and runway. The 3D builders and sim formulas both consume `GarmentDesign` from `fashion.ts`.
- Preserve the Worker simulation path and local fallback. Preserve the WebGL2 fallback and 2D management fallback when 3D initialization fails.
- Default `t-shirt`/`hoodie`/`formal-shirt`/`dress` designs with cotton/solid/tailored defaults must preserve legacy unit cost, recommended price, demand multiplier and production/migration behavior tested in `test/fashion.test.ts`, `test/sim.test.ts` and `test/save.test.ts`.
- All procedural garment geometry must remain finite, fitted to the body frame, and distinct per category. Geometry/material caches are shared: do not dispose cached fabric/hardware resources from individual garment/character disposals; dispose owned geometries only.
- Main entry must not statically import `scene.ts` or `three`; the 3D engine stays in the lazy scene chunk. Do not import `fabrics.ts` into `main.ts`.
- Respect `prefers-reduced-motion`; keep touch targets usable at 390px; preserve responsive breakpoints (393px and 1024px verified with zero overflow).
- Android build needs JDK 21 (Gradle 8.14.3 rejects JDK 27) and Build-Tools 36.0.0 pinned in `android/app/build.gradle` and root `subprojects` block. Do not commit `android/local.properties`, `.gradle-user/`, `.android-user/`, `android/app/build`, or copied Android web assets.
- Keep service-worker registration production-only and guarded by `'serviceWorker' in navigator`; never cache cross-origin/non-GET requests. The release APK is unsigned (release candidate); the debug APK is debug-key signed. Do not present debug signing as production release signing.

## Verification

- `npm ci`, `npm test` (33 tests), `npm run typecheck`, `npm run build`, `npm run android:sync`.
- Android native:
  `export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home ANDROID_HOME="$HOME/Library/Android/sdk" ANDROID_SDK_ROOT="$HOME/Library/Android/sdk" ANDROID_USER_HOME="$PWD/.android-user" GRADLE_USER_HOME="$PWD/.gradle-user"; npm run android:sync; cd android && ./gradlew clean assembleDebug assembleRelease --no-daemon`
- APK verification with Build-Tools 36.0.0 `aapt dump badging`, `apksigner verify --verbose --print-certs`, `unzip -t`, asset hash comparison against `dist/`/`public/`, and SHA-256 in `artifacts/v0.2.0/SHA256SUMS.txt`.
- Reports and limitations: `README.md`, `docs/TEST_REPORT.md`, `docs/PERFORMANCE.md`, `docs/RELEASE_NOTES_v0.2.0.md`. Do not claim Android device runtime, WebGPU runtime, or live disconnected service-worker verification that has not been performed.
