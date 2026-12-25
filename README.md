# Praha Fashion Tycoon v0.5.0

> Release status: **v0.5.0 release candidate (pre-release)** — Android release signing is not configured; an unsigned release APK and a debug-signed installable APK are provided. See [docs/RELEASE_NOTES_v0.5.0.md](docs/RELEASE_NOTES_v0.5.0.md).

An offline-capable 3D fashion-business simulator built with TypeScript, Vite, Three.js, a Web Worker simulation and Capacitor Android. Garments, fabrics and most of the character are generated procedurally in code; the face uses a bundled morph-target head model (Face Cap, from the Three.js examples) with ARKit-style blendshapes for expressions, tinted to match the body skin tone, with procedural PBR eyes. Draped garment panels (dress drape, saree pallu, lehenga dupatta, wedding veil) run a lightweight Verlet cloth simulation with body-collision capsules. The runway is a photoscanned PBR stage (marble, steel plate and granite maps from Poly Haven) with planar dynamic reflections, a clearcoat flake shader, parallax-occluded panels, leaf translucency, cascaded shadow maps, a CPU ripple simulation in the mirror pools, volumetric smoke, heat haze, god rays and per-object motion blur.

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
- **Model & presentation** — female/male models, height, shoulders, chest/bust, waist, hips and leg proportion, 8 skin tones, 8 hairstyles, hair/eye colour, 5 footwear styles, 6 accessories, 10 animation poses, 5 expressions, 4 backgrounds, 4 lighting presets and product photography mode. Camera views: front, side, rear, 360° orbit, portrait and close-up; drag/pinch/scroll to orbit and zoom. In the Atelier the arrow keys walk and turn the model (Left/Right turn, Up/Down walk) and releasing them returns to the selected pose.
- **Collections** — save, edit in studio, duplicate, produce and reprice. Each card shows a locally rendered thumbnail of the actual designed garment, plus unit cost, stock, sales, margin, quality, return rate, production time, batch limit and demographic.
- **Business** — hire staff (also raises production capacity), run campaigns, expand boutiques and stage paid runway shows (requires 2 stocked collections, 7-day cooldown, $1,200).
- **Runway** — 4 models wear your actual stocked designs in a looping choreography inside a photoscanned luxury runway hall: polished marble deck over a real-time planar reflection, mirror water rills on both sides with a clickable CPU ripple simulation, steel-plate body and portal with parallax-occluded relief, granite columns, LED brand screen, truss and moving-head beams, instanced detailed audience, photographer pit with flashes, volumetric smoke, planters with translucent foliage, backstage vanity mirrors and garment rail, cascaded shadows, god rays, heat haze, per-object motion blur, cinematic tracking camera and manual orbit mode.
- **Reports** — daily revenue chart, top collections, activity log and live runtime diagnostics (measured FPS, frame time, pixel ratio, draw calls, triangles).
- **Open for day** — closes a trading day: sales depend on price fit, design appeal, fabric, pattern, brand positioning, reputation, buzz, campaigns, trends, stores and staff. Returns reduce sold units and restock inventory. Buzz decays daily.

## System overview

| Area | Implementation |
| --- | --- |
| Domain model | `src/fashion.ts` — shared garment, fabric, pattern and design definitions, validation and business formulas |
| Simulation | `src/sim.ts`, `src/simulation.ts`, `src/simulation.worker.ts` — immutable actions, Worker execution with local fallback |
| Character engine | `src/character.ts`, `src/body.ts` — continuous skinned torso/arms/legs, hands and footwear, 10 skeletal clips with crossfades, two-bone arm IK and foot IK, morph-target facial expressions, hair styles, accessories |
| Face model | `src/faceModel.ts`, `public/models/facecap.glb`, `public/basis/` — GLTF + KTX2 + Meshopt loaded scanned head with 52 ARKit blendshapes, eye-distance normalisation, calibrated texture luminance and eye centres; local procedural head fallback when the model cannot load |
| Cloth simulation | `src/cloth.ts` — Verlet/PBD cloth panels with pinned rows, distance/shear/bend constraints, wind, gravity and rig-following capsule collisions for draped garment parts |
| Garment engine | `src/garment-geometry.ts`, `src/garments-core.ts`, `src/garments.ts` — tailored torso shells with repaired neckline projection, collars/lapels/hoods/turtlenecks, articulated sleeves with cuffs, articulated trousers/skirts with waistbands, pockets, plackets, buttons/zippers, embroidery, drapes, 18 garment builders |
| Fabric engine | `src/fabrics.ts` — PBR `MeshPhysicalMaterial` per fabric, 512 px procedural weave/pattern albedo textures, procedural normal maps, fabric-specific roughness/sheen/clearcoat and anisotropy for silk/satin/velvet |
| Rendering effects | `src/effects.ts` — material-hook pipeline (composes CSM with custom shader patches), cascaded shadow maps, clearcoat flake shader, steep parallax occlusion mapping, planar reflection sampling, CPU ripple simulation + water shader, volumetric smoke raymarch, leaf translucency + foliage cards, and the cinematic post-processing composer (per-object motion blur velocity mask, heat haze, god rays) |
| Photoscanned assets | `public/textures/` — Poly Haven CC0 1k PBR sets (`marble_01`, `metal_plate_02`, `granite_tile_02`: diffuse, normal GL, roughness, displacement) used for the runway stage |
| 3D scenes | `src/scene.ts` — neutral 360° cyclorama studio with PMREM studio environment, boutique, luxury runway whose full audience and chairs render in one draw call via a shader-animated `InstancedMesh`; planar `Reflector` + layer exclusion for the deck and water rills; WebGPU attempt with WebGL2 fallback; local WebGL thumbnail renderer; adaptive quality; context recovery |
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

### Character and garment engines (v0.4)

- **Character** — lofted, continuously skinned torso (`SkinnedMesh` bound to pelvis/spine/chest), arms (shoulder/elbow/wrist with dome shoulder caps) and legs (hip/knee/ankle), sculpted hands with fingers and nails, five footwear types with extruded soles, accessories and 18-bone rig. Proportions were retuned to 1.8 m base height with natural leg/torso/head ratios.
- **Face** — the bundled Face Cap scanned head (2,694 vertices, 52 ARKit-style blendshapes, KTX2 albedo) is normalised to the rig using the eye distance and driven by `morphTargetInfluences` for blinking and the five expressions (`neutral`, `smile`, `confident`, `surprised`, `serious`). Its material normalises the scan texture luminance against the mean measured at load and multiplies the exact body skin colour (same roughness/sheen/clearcoat) so face and body always match; procedural PBR eyeballs (sclera, iris in the chosen eye colour, pupil, catch-light) sit inside the scanned eyelids. If the model cannot be loaded, the procedural face is used instead.
- **Animation** — 10 clips (`idle`, `walk`, `run`, `sit`, `turn`, `shop`, `holdBags`, `examine`, `pose`, `runway`) played through `AnimationMixer` with crossfades, analytic two-bone arm IK and foot-lock IK with stride, lift, stance and crossover parameters per clip; hair sway follows walk/run/runway motion.
- **Hair** — 8 styles (`short`, `fade`, `bob`, `long`, `bun`, `ponytail`, `curly`, `braid`) built from raised crown caps, continuous curved hair volumes with grooved strands, surface strand geometry following the flow from crown to hem, loose border strands, sculpted buns, ponytails, curls and braids, with procedural strand albedo/normal maps and anisotropic hair highlights.
- **Cloth** — dress side drape, saree pallu/back fall, lehenga dupatta and wedding veil are simulated as pinned Verlet cloth panels (`src/cloth.ts`) with structural/shear/bend constraints, damping, gravity, soft wind and capsule collisions derived from the animated rig. Panels are pre-warmed when equipped; rigid trims are skipped on simulated panels so borders stay attached.
- **Crowd** — the runway audience and chairs (96 seats) are merged into one geometry with per-vertex part ids and rendered with a single `InstancedMesh`; per-instance colours, builds, head scale, bun visibility, head turns and clapping are evaluated in the shader (one draw call, zero CPU per-frame cost).
- **Garments** — `addTorso` now reprojects lowered neckline vertices onto the garment surface so necklines open cleanly instead of collapsing into the body; sleeveless bodices taper above the chest to form armholes. Collars (classic shirt, mandarin, lapel/shawl, hood, turtleneck, off-shoulder, halter), articulated sleeves with cuffs, waistbands, fly, belt loops, sewn pockets, plackets, buttons, zippers, belts, embroidery beads and logo decals are generated. All 18 garment categories keep their distinct silhouettes and now form real layered garments with thickness and trims.
- **Fabrics** — 13 fabric definitions (Cotton, Silk, Denim, Wool, Leather, Linen, Polyester, Velvet, Satin, Chiffon, Georgette, Knitted, Lace) with 512 px procedural albedo/weave textures (solid or patterned), procedural normal maps, thicker material settings and tuned sheen/clearcoat so cloth avoids flat colour and plastic shine. Business values are unchanged.

### Rendering, performance and offline

- The Three.js scene is lazy-loaded (`scene-*.js` chunk); the entry bundle is ~91 kB minified. WebGPU (`WebGPURenderer`) is attempted first when the browser exposes `navigator.gpu` and `VideoFrame`; WebGL2 is used otherwise or if WebGPU initialization fails.
- **Runway effects (v0.5, WebGL2):** three-cascade CSM shadows (`three/addons/csm`) replace the key-light shadow in every mode; a planar `Reflector` renders the stage into an HDR half-float target that the marble deck hook and water shader sample with Fresnel weighting; the clearcoat flake shader perturbs the deck's clearcoat normal per hash cell and adds micro-glints; steep parallax occlusion mapping (12 layers + refinement) drives the steel-plate body, portal arch and granite columns; the mirror pools use a 64×320 CPU heightfield ripple solver with ambient drops and pointer raycast drops; four raymarched volumetric smoke volumes use 3D fbm density; the composer adds per-object motion blur (half-res velocity mask pass of the runway models only), lower-band heat haze shimmer and screen-space god rays from the LED wall and spotlight anchors. The deck, water and smoke live on layer 1 so the reflection camera (layer 0) skips them. Low quality and battery saving use the direct render path.
- Material patches go through a single hook pipeline so CSM, clearcoat flakes, planar reflections, parallax, leaf translucency, crowd animation and face skin matching can all coexist on one material; thumbnail rendering swaps cached CSM materials for plain clones.
- ACES Filmic tone mapping, PCF soft shadows, contact shadows, a PMREM studio environment generated once from a procedural softbox room (used by studio, boutique and thumbnail rendering), key/fill/rim lights, 360° neutral studio cyclorama (all camera angles stay inside the studio), single-draw-call shader-animated audience, pooled camera flashes, shared caches for fabric materials/patterns and shared hardware geometry, high/low character LOD, frustum culling, and explicit geometry/mesh disposal.
- Quality presets (Auto/High/Medium/Low), adaptive pixel ratio based on measured wall-clock FPS, battery-saving mode (30 FPS cap, 0.85× pixel cap, shadows off), and low-memory mode are available under **Reports → Performance & battery**.
- Graphics context loss triggers a scene rebuild while preserving UI and game state; the page pauses rendering when hidden and resumes on return.
- Saves use IndexedDB with localStorage fallback. Version-1 saves migrate automatically; legacy version-2 saves without design fields are normalized with default cotton designs that preserve their original colour, category, price and production cost. Save schema remains version 2.
- In production the service worker (`cache v7`) caches the app shell and same-origin assets on demand for offline play, including the face model, KTX2 transcoder and photoscanned runway textures fetched at runtime.
- Android: Capacitor app `com.praha.fashiontycoon`, version `0.5.0` (code 7), minSdk 24, target/compileSdk 36, branded adaptive/round/legacy icons and portrait/landscape splash screens. Native `MainActivity.onBackPressed` calls `window.__prahaHandleBack()` to return to the atelier before exiting. The bundle contains no native ABI libraries, so the APK is architecture-independent (ARM64 compatible).

## Verification

See [docs/TEST_REPORT.md](docs/TEST_REPORT.md) and [docs/PERFORMANCE.md](docs/PERFORMANCE.md) for full commands, results and limitations.

- `npm test`: **33/33 passing**.
- `npm run typecheck`: passed.
- `npm run build`: passed (production chunks: entry 90.61 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,470.98 kB; bundled `models/facecap.glb` 325 KB, `basis/` transcoder 570 KB and `textures/` photoscanned maps ~4.5 MB).
- `npm run android:sync`: passed.
- Gradle `clean assembleDebug assembleRelease --no-daemon`: **BUILD SUCCESSFUL** (220 tasks; JDK 21, Build-Tools 36.0.0).
- APK verification: package `com.praha.fashiontycoon`, label `Praha Fashion Tycoon`, versionName `0.5.0`, versionCode `7`, minSdk 24, target/compileSdk 36, launch activity `com.praha.fashiontycoon.MainActivity`, zip integrity OK; debug APK verifies with APK Signature Scheme v2 using the Android Debug certificate; release APK is unsigned (release candidate).
  - `PrahaFashionTycoon-v0.5.0-universal-debug.apk` — 10,502,767 bytes — SHA-256 `5c03a10c1abfa2a74ae864879643091b7caa17ae922f746e630625c995b2cbb1`
  - `PrahaFashionTycoon-v0.5.0-universal-release-unsigned.apk` — 9,164,211 bytes — SHA-256 `a678c6081f6cf98bd25a28c205632eb8e39d5db0b7b8a6fd185209279d707be7`
- Browser verification on this Mac (WebGL2, 1280×800 and phone 393×852): app loads with scanned face model, no console errors; runway runs at 55–60 FPS reported with composer, planar reflection, volumetric smoke and cascaded shadows active, while studio and boutique remain at 60 FPS. The photoscanned stage, mirror-pool ripples and reflections, god rays, motion blur, planters and the new screenshots `runway-show.jpg`, `runway-closeup.jpg`, `mobile-runway.jpg`, `mobile-runway-model.jpg` were inspected and saved in `docs/screenshots/`.
- Graphify code graph refreshed after the rebuild: 868 nodes, 2,318 edges, 52 communities.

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
  - `artifacts/v0.5.0/PrahaFashionTycoon-v0.5.0-universal-debug.apk`
  - `artifacts/v0.5.0/PrahaFashionTycoon-v0.5.0-universal-release-unsigned.apk`
  - `artifacts/v0.5.0/SHA256SUMS.txt`
  - `artifacts/v0.5.0/RELEASE-NOTES-v0.5.0.md`
- The APK contains no native ABI libraries, so the single universal APK is architecture-independent and ARM64-compatible.

## Deliverables

- Source code, production web build (`dist/`, rebuilt by `npm run build`)
- Gameplay screenshots in [docs/screenshots](docs/screenshots)
- Test report: [docs/TEST_REPORT.md](docs/TEST_REPORT.md)
- Performance report: [docs/PERFORMANCE.md](docs/PERFORMANCE.md)
- Release notes: [docs/RELEASE_NOTES_v0.5.0.md](docs/RELEASE_NOTES_v0.5.0.md)
- Changelog: [CHANGELOG.md](CHANGELOG.md)
- Android APKs and checksums in [artifacts/v0.5.0](artifacts/v0.5.0)
- Updated project graph locally in `graphify-out/` (regenerated with Graphify, ignored by Git)

## Known limitations

- **No Android device or emulator was available in this environment**, so APK installation, touch gameplay, hardware back button, pause/resume, WebGL context recovery and actual FPS on Android hardware are not device-verified. Gradle debug/release builds, manifest, assets, version, icon/splash resources and APK contents were verified on this Mac.
- **WebGPU was not exercised in the test browser**: it reported no `navigator.gpu`/`VideoFrame`, so the verified path is the WebGL2 fallback. The v0.5 effects (CSM, planar reflection, ripple simulation, post-processing composer) and photoscanned path are enabled only on WebGL2; WebGPU initialization falls back to the standard direct render path.
- Performance numbers in `docs/PERFORMANCE.md` are measurements from this Mac's browser, not benchmark results for mid-range Android hardware.
- The photoscanned textures add ~4.5 MB to the APK; procedural fallbacks are used if a texture fails to load. The audience and scanned face remain stylised rather than photorealistic.
- **Release signing is not configured**: the release APK is unsigned (release candidate) and the debug APK is signed with the debug keystore and installable for testing. A production signing key is not included.
- Offline service-worker registration is production-only; it is skipped in the dev server and when the browser lacks the Service Worker API. A live disconnected reload was not executable in the automated browser used here (it reported no `navigator.serviceWorker`).
- **Visual quality**: the character uses a scanned morph-target head whose luminance is tinted to match the body skin material, procedural PBR eyes, strand-detailed procedural hair and a skinned body; garments have tailored collars, trims, seams, fabric maps and simulated drapes. It is still a stylized real-time result rather than a photogrammetry-grade avatar; cloth simulation covers selected drape panels (not full-skirt collision), and rigid garment pieces can still show fit artefacts in extreme poses. Automated visual inspection covered the default outfits, selected garment previews (dress, lehenga, saree, suit), the runway crowd and the phone layout; it was not a frame-by-frame QA of all 18 categories × 13 fabrics × 10 poses.
- The application has one boutique floor scene with up to four displayed collections rather than multiple separately explorable boutique interiors.
