# Praha Fashion Tycoon v0.2.0

> Release status: **v0.2.0 release candidate (pre-release)** — Android release signing is not configured; an unsigned release APK and a debug-signed installable APK are provided. See [docs/RELEASE_NOTES_v0.2.0.md](docs/RELEASE_NOTES_v0.2.0.md).

An offline-capable 3D fashion-business simulator built with TypeScript, Vite, Three.js, a Web Worker simulation and Capacitor Android. Every garment is generated procedurally in code — no external 3D models, no Blender, no placeholder product images.

![Designer workspace](docs/screenshots/designer-workspace.jpg)

## Run locally

Requires Node.js 20.19+ or 22.12+.

```sh
npm ci             # install exact lockfile dependencies
npm run dev        # Vite on http://localhost:3000
npm test           # 33 tests (13 baseline + 20 new)
npm run typecheck  # strict TypeScript
npm run build      # production build to dist/
npm run preview    # serve the production build
```

## Gameplay

You run Praha Atelier: design a garment, fit it to a model, price it, launch stock, open the boutique, stage runway shows and grow the business.

- **Designer** — build a garment from 18 categories and 13 fabrics; adjust colour, 10 procedural patterns, pattern scale/rotation/spacing/placement, logo text/colour/placement, neckline, sleeve, collar, fit, length, thickness, embroidery, pockets, buttons, zipper and belt. The 3D preview, cost, retail recommendation, margin, quality, demand signal, return risk, brand positioning, demographic, production time, fabric usage and runway appeal update live. Undo/redo covers draft changes (or ⌘/Ctrl+Z / Shift+Z outside inputs).
- **Model & presentation** — female/male models, height, shoulders, chest/bust, waist, hips and leg proportion, 8 skin tones, 8 hairstyles, hair/eye colour, 5 footwear styles, 6 accessories, 10 animation poses, 5 expressions, 4 backgrounds, 4 lighting presets and product photography mode. Camera views: front, side, rear and 360° orbit; drag/pinch/scroll to orbit and zoom.
- **Collections** — save, edit in studio, duplicate, produce and reprice. Each card shows a locally rendered thumbnail of the actual designed garment, plus unit cost, stock, sales, margin, quality, return rate, production time, batch limit and demographic.
- **Business** — hire staff (also raises production capacity), run campaigns, expand boutiques and stage paid runway shows (requires 2 stocked collections, 7-day cooldown, $1,200).
- **Runway** — 4 models wear your actual stocked designs in a looping choreography with backstage preparation, PRAHA sign, audience, moving spotlights/beams, camera flashes, automatic cinematic camera and manual orbit camera.
- **Reports** — daily revenue chart, top collections, activity log and live runtime diagnostics (measured FPS, frame time, pixel ratio, draw calls, triangles).
- **Open for day** — closes a trading day: sales depend on price fit, design appeal, fabric, pattern, brand positioning, reputation, buzz, campaigns, trends, stores and staff. Returns reduce sold units and restock inventory. Buzz decays daily.

## System overview

| Area | Implementation |
| --- | --- |
| Domain model | `src/fashion.ts` — shared garment, fabric, pattern and design definitions, validation and business formulas |
| Simulation | `src/sim.ts`, `src/simulation.ts`, `src/simulation.worker.ts` — immutable actions, Worker execution with local fallback |
| Character engine | `src/character.ts`, `src/body.ts` — rounded procedural body, `SkinnedMesh` torso, face, eyes/brows/nose/lips/ears, hair shells, hands, footwear, accessories, skeletal rig, `AnimationMixer` clips, two-bone IK, expressions |
| Garment engine | `src/garment-geometry.ts`, `src/garments-core.ts`, `src/garments.ts` — lofted shells, limb tubes, ribbons, extrusions, lathe layers, seams, hardware, embroidery, decals, 18 garment builders |
| Fabric engine | `src/fabrics.ts` — PBR `MeshPhysicalMaterial` per fabric, procedural pattern canvas textures, procedural normal maps, fabric-specific roughness/sheen/clearcoat |
| 3D scenes | `src/scene.ts` — atelier, boutique and runway environments; WebGPU attempt with WebGL2 fallback; local WebGL thumbnail renderer; adaptive quality; context recovery |
| UI | `src/main.ts`, `src/style.css` — responsive five-tab workspace; no Three.js in the entry bundle |
| Saves | `src/save.ts` — IndexedDB primary, localStorage fallback; v1 and legacy v2 saves normalized without losing progress |
| Offline | `src/main.ts`, `public/service-worker.js` — production-only service-worker registration with app-shell and on-demand asset caching |
| Android | `android/`, `capacitor.config.ts`, `android/app/src/main/java/com/praha/fashiontycoon/MainActivity.java` — Capacitor 8.7.2, branded icons/splash, native back-button hook |

### Shared garment definitions

Designs are stored on each product as a `GarmentDesign` (see `src/fashion.ts`). The studio preview, boutique mannequins and racks, catalogue thumbnails, runway models and simulation formulas all read the same object. Changing a design updates its real 3D geometry and its economics; there are no separate department-only representations.

### Business effects of clothing design

- **Fabric requirements / material cost** — garment yardage × garment length and thickness factors × fabric cost factor × pattern/detailing multipliers.
- **Manufacturing complexity / production time / batch limit** — garment base minutes + sleeve/collar/hardware/embroidery/pattern/logo add-ons; batch limit is staff daily capacity divided by unit production time.
- **Product quality / brand positioning / target demographic** — quality tier, fabric perceived quality, garment quality, embroidery, logo, pattern and complexity.
- **Customer demand** — garment/fabric/pattern appeal, fit, neckline, length, embellishment, brand tier vs reputation, buzz from runway shows, campaigns, trend and price fit.
- **Retail price / profitability** — recommended retail price and margin from fabric/garment/pattern/detailing; unit cost and operating expenses feed daily cash flow.
- **Return rates** — garment/fabric risk, fit and quality affect returns; returned units are restocked and netted out of sold units and revenue.
- **Runway appeal** — fabric drape/comfort/quality, complexity, embroidery, pattern and logo feed runway look scores, which drive reputation and customer interest gains.

### Character and garment engines

- Characters use a rounded lofted/skinned body with anatomically influenced proportions, a 18-bone hierarchy (`pelvis`, `spine`, `chest`, `neck`, `head`, arms, legs), a skinned torso (`THREE.SkinnedMesh` bound to pelvis/spine/chest), separate shoulder/elbow/wrist and hip/knee/ankle joints, procedural hands/fingers, footwear and facial groups.
- 10 animation clips (`idle`, `walk`, `run`, `sit`, `turn`, `shop`, `holdBags`, `examine`, `pose`, `runway`) are skeletal quaternion tracks played through `AnimationMixer` with crossfades; facial expressions blend brow/eye/mouth transforms; `pose`, `examine` and `shop` use analytic two-bone IK for hands.
- Hair is built from head-conforming profile shells, crown caps, swept hairlines and style-specific geometry (short, fade, bob, long, bun, ponytail, curly, braid).
- 18 garment generators create distinct silhouettes with fitted torso shells, articulated sleeves, split trouser legs, flared/layered skirts, draped saree/dupatta/veil ribbons, collars/lapels/hoods, seams, pockets, buttons, zippers, belts, embroidery beads and logo decals. All geometry is parametric to the character's body frame; fit ease and layer offsets prevent clipping.
- 13 fabrics each have unique weight, roughness, sheen, durability, comfort, flexibility, cost, quality, demand, return and drape values, reflected in PBR material parameters and procedural micro-normal maps. 10 procedural patterns are drawn to canvas textures with scale/rotation/spacing/colour controls.

### Rendering, performance and offline

- The Three.js scene is lazy-loaded (`scene-*.js` chunk); the entry bundle is ~91 kB minified. WebGPU (`WebGPURenderer`) is attempted first when the browser exposes `navigator.gpu` and `VideoFrame`; WebGL2 is used otherwise or if WebGPU initialization fails.
- ACES Filmic tone mapping, PCF soft shadows, contact shadows, environment lighting, key/fill/rim lights, instanced audience, pooled camera flashes, shared caches for fabric materials/patterns and shared hardware geometry, high/low character LOD, frustum culling, and explicit geometry/material disposal.
- Quality presets (Auto/High/Medium/Low), adaptive pixel ratio based on measured wall-clock FPS, battery-saving mode (30 FPS cap, 0.85× pixel cap, shadows off), and low-memory mode are available under **Reports → Performance & battery**.
- Graphics context loss triggers a scene rebuild while preserving UI and game state; the page pauses rendering when hidden and resumes on return.
- Saves use IndexedDB with localStorage fallback. Version-1 saves migrate automatically; legacy version-2 saves without design fields are normalized with default cotton designs that preserve their original colour, category, price and production cost. Legacy save entries are retained.
- In production the service worker caches the app shell and same-origin assets on demand for offline play. Registration is skipped in development and when the browser has no Service Worker API.
- Android: Capacitor app `com.praha.fashiontycoon`, version `0.2.0` (code 2), minSdk 24, target/compileSdk 36, branded adaptive/round/legacy icons and portrait/landscape splash screens. Native `MainActivity.onBackPressed` calls `window.__prahaHandleBack()` to return to the atelier before exiting. The bundle contains no native ABI libraries, so the APK is architecture-independent (ARM64 compatible).

## Verification

See [docs/TEST_REPORT.md](docs/TEST_REPORT.md) and [docs/PERFORMANCE.md](docs/PERFORMANCE.md) for full commands, results and limitations.

- `npm ci`: 118 packages installed from the lockfile, 0 vulnerabilities reported.
- `npm test`: **33/33 passing** (all 13 original tests retained).
- `npm run typecheck`: passed.
- `npm run build`: passed (production chunks: entry 91.29 kB, CSS 24.27 kB, worker 27.03 kB, lazy scene 1,203.01 kB / 326.61 kB gzip).
- `npm run android:sync`: passed.
- Gradle `clean assembleDebug assembleRelease --no-daemon`: **BUILD SUCCESSFUL** (JDK 21, Build-Tools 36.0.0).
- APK verification: package `com.praha.fashiontycoon`, label `Praha Fashion Tycoon`, versionName `0.2.0`, versionCode `2`, minSdk 24, target/compileSdk 36, launch activity `com.praha.fashiontycoon.MainActivity`, zip integrity OK, bundled web assets and service worker match `dist/`/`public/`. Debug APK verifies with APK Signature Scheme v2 using the Android Debug certificate; release APK is unsigned (release candidate).
- Production preview startup was exercised at `http://localhost:4173/` on WebGL2 (56–60 FPS on this Mac, no uncaught script errors).
- Browser-verified during development at 1280px, 1024px and 393px widths with zero horizontal overflow; live WebGL2 rendering at 58–60 FPS on this Mac; battery-saving measured at 29.9 FPS / 33.4 ms frames; context-loss recovery tested; designer/collections/boutique/runway/business/reports flows exercised.
- Service-worker cache logic was verified with a mocked CacheStorage/fetch harness (same-origin app-shell caching, offline navigation fallback, cached subresource serving, ignore non-GET/cross-origin). Live disconnected reload could not be exercised in the automated browser because it exposes no `navigator.serviceWorker` API.

## Android build

Gradle 8.14.3 supports up to Java 24; the machine's default JDK 27 fails with `Unsupported class file major version 71`. Use JDK 21 and the installed Build-Tools 36.0.0:

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export ANDROID_USER_HOME="$PWD/.android-user"
export GRADLE_USER_HOME="$PWD/.gradle-user"
npm ci
npm run android:sync
cd android
./gradlew clean assembleDebug assembleRelease --no-daemon
```

If `android/local.properties` is missing, create it with `sdk.dir=/absolute/path/to/Android/sdk` (it is local-only and ignored by Git).

Outputs:

- `android/app/build/outputs/apk/debug/app-debug.apk` (signed with the debug key, installable)
- `android/app/build/outputs/apk/release/app-release-unsigned.apk` (unsigned release build)
- Verified delivery copies:
  - `artifacts/v0.2.0/PrahaFashionTycoon-v0.2.0-universal-debug.apk`
  - `artifacts/v0.2.0/PrahaFashionTycoon-v0.2.0-universal-release-unsigned.apk`
  - `artifacts/v0.2.0/SHA256SUMS.txt`
  - `artifacts/v0.2.0/RELEASE-NOTES-v0.2.0.md`
- The APK contains no native ABI libraries, so the single universal APK is architecture-independent and ARM64-compatible.

## Deliverables

- Source code, production web build (`dist/`, rebuilt by `npm run build`)
- Gameplay screenshots in [docs/screenshots](docs/screenshots)
- Test report: [docs/TEST_REPORT.md](docs/TEST_REPORT.md)
- Performance report: [docs/PERFORMANCE.md](docs/PERFORMANCE.md)
- Release notes: [docs/RELEASE_NOTES_v0.2.0.md](docs/RELEASE_NOTES_v0.2.0.md)
- Changelog: [CHANGELOG.md](CHANGELOG.md)
- Android APKs and checksums in [artifacts/v0.2.0](artifacts/v0.2.0)
- Updated project graph locally in `graphify-out/` (regenerated with Graphify, ignored by Git)

## Known limitations

- **No Android device or emulator was available in this environment**, so APK installation, touch gameplay, hardware back button, pause/resume, WebGL context recovery and actual FPS on Android hardware are not device-verified. Gradle debug/release builds, manifest, assets, version, icon/splash resources and APK contents were verified on this Mac.
- **WebGPU was not exercised in the test browser**: it reported no `navigator.gpu`/`VideoFrame`, so the verified path is the WebGL2 fallback. WebGPU initialization and fallback code is implemented but not runtime-verified here.
- Performance numbers in `docs/PERFORMANCE.md` are measurements from this Mac's browser, not benchmark results for mid-range Android hardware.
- **Release signing is not configured**: the release APK is unsigned (release candidate) and the debug APK is signed with the debug keystore and installable for testing. A production signing key is not included.
- Offline service-worker registration is production-only; it is skipped in the dev server and when the browser lacks the Service Worker API. Cache logic is mock-verified, but a live disconnected reload was not executable in the automated browser used here (it reported no `navigator.serviceWorker`).
- Characters are stylized procedural models (not photorealistic scans); facial animation uses transform blending rather than skeletal blendshape/morph targets. The application has one boutique floor scene with up to four displayed collections rather than multiple separately explorable boutique interiors.
