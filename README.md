# Praha Fashion Tycoon v0.3.0

> Release status: **v0.3.0 release candidate (pre-release)** — Android release signing is not configured; an unsigned release APK and a debug-signed installable APK are provided. See [docs/RELEASE_NOTES_v0.3.0.md](docs/RELEASE_NOTES_v0.3.0.md).

An offline-capable 3D fashion-business simulator built with TypeScript, Vite, Three.js, a Web Worker simulation and Capacitor Android. Garments, fabrics and most of the character are generated procedurally in code; the face uses a bundled morph-target head model (Face Cap, from the Three.js examples) with ARKit-style blendshapes for expressions.

![Designer workspace](docs/screenshots/designer-workspace.jpg)

## Run locally

Requires Node.js 20.19+ or 22.12+.

```sh
npm ci             # install exact lockfile dependencies
npm run dev        # Vite on http://localhost:3000
npm test           # 33 tests
npm run typecheck  # strict TypeScript
npm run build      # production build to dist/
npm run preview    # serve the production build
```

## Gameplay

You run Praha Atelier: design a garment, fit it to a model, price it, launch stock, open the boutique, stage runway shows and grow the business.

- **Designer** — build a garment from 18 categories and 13 fabrics; adjust colour, 10 procedural patterns, pattern scale/rotation/spacing/placement, logo text/colour/placement, neckline, sleeve, collar, fit, length, thickness, embroidery, pockets, buttons, zipper and belt. On mobile the controls collapse into a compact bottom sheet (Garments / Fabric / Color & print / Fit / Model / Pricing) while the 3D stage stays visible above it. The 3D preview, cost, retail recommendation, margin, quality, demand signal, return risk, brand positioning, demographic, production time, fabric usage and runway appeal update live. Undo/redo covers draft changes (or ⌘/Ctrl+Z / Shift+Z outside inputs).
- **Model & presentation** — female/male models, height, shoulders, chest/bust, waist, hips and leg proportion, 8 skin tones, 8 hairstyles, hair/eye colour, 5 footwear styles, 6 accessories, 10 animation poses, 5 expressions, 4 backgrounds, 4 lighting presets and product photography mode. Camera views: front, side, rear, 360° orbit, portrait and close-up; drag/pinch/scroll to orbit and zoom.
- **Collections** — save, edit in studio, duplicate, produce and reprice. Each card shows a locally rendered thumbnail of the actual designed garment, plus unit cost, stock, sales, margin, quality, return rate, production time, batch limit and demographic.
- **Business** — hire staff (also raises production capacity), run campaigns, expand boutiques and stage paid runway shows (requires 2 stocked collections, 7-day cooldown, $1,200).
- **Runway** — 4 models wear your actual stocked designs in a looping choreography inside a dark luxury runway hall: art-deco portal, LED brand screen, truss and moving-head beams, instanced detailed audience, photographer pit with flashes, backstage vanity mirrors and garment rail, cinematic tracking camera and manual orbit mode.
- **Reports** — daily revenue chart, top collections, activity log and live runtime diagnostics (measured FPS, frame time, pixel ratio, draw calls, triangles).
- **Open for day** — closes a trading day: sales depend on price fit, design appeal, fabric, pattern, brand positioning, reputation, buzz, campaigns, trends, stores and staff. Returns reduce sold units and restock inventory. Buzz decays daily.

## System overview

| Area | Implementation |
| --- | --- |
| Domain model | `src/fashion.ts` — shared garment, fabric, pattern and design definitions, validation and business formulas |
| Simulation | `src/sim.ts`, `src/simulation.ts`, `src/simulation.worker.ts` — immutable actions, Worker execution with local fallback |
| Character engine | `src/character.ts`, `src/body.ts` — continuous skinned torso/arms/legs, hands and footwear, 10 skeletal clips with crossfades, two-bone arm IK and foot IK, morph-target facial expressions, hair styles, accessories |
| Face model | `src/faceModel.ts`, `public/models/facecap.glb`, `public/basis/` — GLTF + KTX2 + Meshopt loaded scanned head with 52 ARKit blendshapes; local procedural head fallback when the model cannot load |
| Garment engine | `src/garment-geometry.ts`, `src/garments-core.ts`, `src/garments.ts` — tailored torso shells with repaired neckline projection, collars/lapels/hoods/turtlenecks, articulated sleeves with cuffs, articulated trousers/skirts with waistbands, pockets, plackets, buttons/zippers, embroidery, drapes, 18 garment builders |
| Fabric engine | `src/fabrics.ts` — PBR `MeshPhysicalMaterial` per fabric, 512 px procedural weave/pattern albedo textures, procedural normal maps, fabric-specific roughness/sheen/clearcoat |
| 3D scenes | `src/scene.ts` — neutral 360° cyclorama studio with softboxes and contact shadow, boutique, redesigned luxury runway; WebGPU attempt with WebGL2 fallback; local WebGL thumbnail renderer; adaptive quality; context recovery |
| UI | `src/main.ts`, `src/style.css` — five-tab workspace, mobile bottom-sheet designer, six camera presets; no Three.js in the entry bundle |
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

### Character and garment engines (v0.3 rebuild)

- **Character** — lofted, continuously skinned torso (`SkinnedMesh` bound to pelvis/spine/chest), arms (shoulder/elbow/wrist with dome shoulder caps) and legs (hip/knee/ankle), sculpted hands with fingers and nails, five footwear types with extruded soles, accessories and 18-bone rig. Proportions were retuned to 1.8 m base height with natural leg/torso/head ratios.
- **Face** — the bundled Face Cap scanned head (2,694 vertices, 52 ARKit-style blendshapes, KTX2 albedo) is normalised to the rig using the eye distance and driven by `morphTargetInfluences` for blinking and the five expressions (`neutral`, `smile`, `confident`, `surprised`, `serious`). If the model cannot be loaded, the procedural face is used instead.
- **Animation** — 10 clips (`idle`, `walk`, `run`, `sit`, `turn`, `shop`, `holdBags`, `examine`, `pose`, `runway`) played through `AnimationMixer` with crossfades, analytic two-bone arm IK and foot-lock IK with stride, lift, stance and crossover parameters per clip; hair sway follows walk/run/runway motion.
- **Hair** — 8 styles (`short`, `fade`, `bob`, `long`, `bun`, `ponytail`, `curly`, `braid`) built from raised crown caps, continuous curved hair volumes with grooved strands and wavy hems, sculpted buns, ponytails, curls and braids, with procedural strand albedo and normal maps.
- **Garments** — `addTorso` now reprojects lowered neckline vertices onto the garment surface so necklines open cleanly instead of collapsing into the body; sleeveless bodices taper above the chest to form armholes. Collars (classic shirt, mandarin, lapel/shawl, hood, turtleneck, off-shoulder, halter), articulated sleeves with cuffs, waistbands, fly, belt loops, sewn pockets, plackets, buttons, zippers, belts, embroidery beads and logo decals are generated. All 18 garment categories keep their distinct silhouettes and now form real layered garments with thickness and trims.
- **Fabrics** — 13 fabric definitions (Cotton, Silk, Denim, Wool, Leather, Linen, Polyester, Velvet, Satin, Chiffon, Georgette, Knitted, Lace) with 512 px procedural albedo/weave textures (solid or patterned), procedural normal maps, thicker material settings and tuned sheen/clearcoat so cloth avoids flat colour and plastic shine. Business values are unchanged.

### Rendering, performance and offline

- The Three.js scene is lazy-loaded (`scene-*.js` chunk); the entry bundle is ~91 kB minified. WebGPU (`WebGPURenderer`) is attempted first when the browser exposes `navigator.gpu` and `VideoFrame`; WebGL2 is used otherwise or if WebGPU initialization fails.
- ACES Filmic tone mapping, PCF soft shadows, contact shadows, environment lighting, key/fill/rim lights, 360° neutral studio cyclorama (all camera angles stay inside the studio), softbox rig hidden in preset views, instanced audience, pooled camera flashes, shared caches for fabric materials/patterns and shared hardware geometry, high/low character LOD, frustum culling, and explicit geometry/mesh disposal.
- Quality presets (Auto/High/Medium/Low), adaptive pixel ratio based on measured wall-clock FPS, battery-saving mode (30 FPS cap, 0.85× pixel cap, shadows off), and low-memory mode are available under **Reports → Performance & battery**.
- Graphics context loss triggers a scene rebuild while preserving UI and game state; the page pauses rendering when hidden and resumes on return.
- Saves use IndexedDB with localStorage fallback. Version-1 saves migrate automatically; legacy version-2 saves without design fields are normalized with default cotton designs that preserve their original colour, category, price and production cost. Save schema remains version 2.
- In production the service worker (`cache v3`) caches the app shell and same-origin assets on demand for offline play, including the face model and KTX2 transcoder fetched at runtime.
- Android: Capacitor app `com.praha.fashiontycoon`, version `0.3.0` (code 3), minSdk 24, target/compileSdk 36, branded adaptive/round/legacy icons and portrait/landscape splash screens. Native `MainActivity.onBackPressed` calls `window.__prahaHandleBack()` to return to the atelier before exiting. The bundle contains no native ABI libraries, so the APK is architecture-independent (ARM64 compatible).

## Verification

See [docs/TEST_REPORT.md](docs/TEST_REPORT.md) and [docs/PERFORMANCE.md](docs/PERFORMANCE.md) for full commands, results and limitations.

- `npm test`: **33/33 passing**.
- `npm run typecheck`: passed.
- `npm run build`: passed (production chunks: entry 90.59 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,375.40 kB / 385.77 kB gzip; bundled `models/facecap.glb` 325 KB and `basis/` transcoder 570 KB).
- `npm run android:sync`: passed.
- Gradle `clean assembleDebug assembleRelease --no-daemon`: **BUILD SUCCESSFUL** (JDK 21, Build-Tools 36.0.0).
- APK verification: package `com.praha.fashiontycoon`, label `Praha Fashion Tycoon`, versionName `0.3.0`, versionCode `3`, minSdk 24, target/compileSdk 36, launch activity `com.praha.fashiontycoon.MainActivity`, zip integrity OK; debug APK verifies with APK Signature Scheme v2 using the Android Debug certificate; release APK is unsigned (release candidate).
  - `PrahaFashionTycoon-v0.3.0-universal-debug.apk` — 5,806,416 bytes — SHA-256 `6027b09f44656480f02f86b139c36ffde2965139a51e3ba78c6993cec86af4e4`
  - `PrahaFashionTycoon-v0.3.0-universal-release-unsigned.apk` — 4,473,252 bytes — SHA-256 `627184d24db95e33a2c7ed84cc3f5b6d7c394c7b10c96bba0fc4942daf71c2e3`
- Browser verification on this Mac (WebGL2, 1280×800 and 393×852 phone viewport): app loads with scanned face model, no console errors on load, 56–60 FPS reported, mobile bottom-sheet layout keeps the 3D stage visible above the compact sheet; front/side/rear/portrait views, dress/saree/lehenga/suit previews and runway scene were captured into `docs/screenshots/`.
- Graphify code graph refreshed after the rebuild: 769 nodes, 2,130 edges, 43 communities.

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
  - `artifacts/v0.3.0/PrahaFashionTycoon-v0.3.0-universal-debug.apk`
  - `artifacts/v0.3.0/PrahaFashionTycoon-v0.3.0-universal-release-unsigned.apk`
  - `artifacts/v0.3.0/SHA256SUMS.txt`
  - `artifacts/v0.3.0/RELEASE-NOTES-v0.3.0.md`
- The APK contains no native ABI libraries, so the single universal APK is architecture-independent and ARM64-compatible.

## Deliverables

- Source code, production web build (`dist/`, rebuilt by `npm run build`)
- Gameplay screenshots in [docs/screenshots](docs/screenshots)
- Test report: [docs/TEST_REPORT.md](docs/TEST_REPORT.md)
- Performance report: [docs/PERFORMANCE.md](docs/PERFORMANCE.md)
- Release notes: [docs/RELEASE_NOTES_v0.3.0.md](docs/RELEASE_NOTES_v0.3.0.md)
- Changelog: [CHANGELOG.md](CHANGELOG.md)
- Android APKs and checksums in [artifacts/v0.3.0](artifacts/v0.3.0)
- Updated project graph locally in `graphify-out/` (regenerated with Graphify, ignored by Git)

## Known limitations

- **No Android device or emulator was available in this environment**, so APK installation, touch gameplay, hardware back button, pause/resume, WebGL context recovery and actual FPS on Android hardware are not device-verified. Gradle debug/release builds, manifest, assets, version, icon/splash resources and APK contents were verified on this Mac.
- **WebGPU was not exercised in the test browser**: it reported no `navigator.gpu`/`VideoFrame`, so the verified path is the WebGL2 fallback. WebGPU initialization and fallback code is implemented but not runtime-verified here.
- Performance numbers in `docs/PERFORMANCE.md` are measurements from this Mac's browser, not benchmark results for mid-range Android hardware.
- **Release signing is not configured**: the release APK is unsigned (release candidate) and the debug APK is signed with the debug keystore and installable for testing. A production signing key is not included.
- Offline service-worker registration is production-only; it is skipped in the dev server and when the browser lacks the Service Worker API. A live disconnected reload was not executable in the automated browser used here (it reported no `navigator.serviceWorker`).
- **Visual quality**: the character now uses a scanned morph-target head with procedural hair and a skinned body, and garments have real collars, trims, seams and fabric maps, but the result is still a stylized real-time model rather than a photogrammetry-grade avatar; facial skin texture is a single tinted scan map (skin tones tint that map rather than a full per-tone bake), and garments can still show fit/clipping artefacts in extreme poses. Automated visual inspection covered the default outfits, a harness of garment previews, the runway scene and the phone layout; it was not a frame-by-frame QA of all 18 categories × 13 fabrics × 10 poses.
- The application has one boutique floor scene with up to four displayed collections rather than multiple separately explorable boutique interiors.
