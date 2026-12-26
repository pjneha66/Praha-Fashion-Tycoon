# Praha Fashion Tycoon v0.6.1

> Release status: **v0.6.1 pre-release** — a signed release APK (project release keystore, APK Signature Scheme v2, landscape-only Android app) and a debug-signed installable APK are provided. See [docs/RELEASE_NOTES_v0.6.1.md](docs/RELEASE_NOTES_v0.6.1.md).

An offline-capable 3D fashion-business simulator built with TypeScript, Vite, Three.js, a Web Worker simulation and Capacitor Android. Garments, fabrics and most of the character are generated procedurally in code; the face uses a bundled morph-target head model (Face Cap, from the Three.js examples) with ARKit-style blendshapes for expressions, tinted to match the body skin tone, with procedural PBR eyes. Draped garment panels (dress drape, saree pallu, lehenga dupatta, wedding veil) run a lightweight Verlet cloth simulation with body-collision capsules. The runway is a photoscanned PBR stage (marble, steel plate and granite maps from Poly Haven) with planar dynamic reflections, a clearcoat flake shader, parallax-occluded panels, leaf translucency, cascaded shadow maps, a CPU ripple simulation in the mirror pools, volumetric smoke, heat haze, god rays and per-object motion blur.

Since v0.6.0 all three stages live in the same palace-garden world: the runway is an open courtyard with a shape-grammar palace gate, SDF guardian lions, space-colonization blossom grove, displacement-mapped cliffs with flow-mapped waterfalls, a refractive koi rill system and a doorway in the backstage wall that models emerge from; the Atelier is an open-air palace courtyard studio with a marble dais inside a koi moat and the cyclorama studio kept for product photography mode; the Boutique is a golden-hour palace terrace with a koi pond, marble balustrade and blossom garden. The sky dome renders volumetric clouds with palette presets, post-processing adds PCSS soft shadows, GTAO, bloom and god rays, and the walking gait was rebuilt with planted feet and foot roll.

![Designer workspace](docs/screenshots/atelier-palace-courtyard.jpg)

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
| Rendering effects | `src/effects.ts` — material-hook pipeline (composes CSM with custom shader patches), cascaded shadow maps + PCSS soft shadows, clearcoat flake shader, steep parallax occlusion mapping, planar reflection sampling, refractive flow-map water shader, CPU ripple simulation, volumetric smoke raymarch, leaf translucency + foliage cards, and the shared cinematic post-processing composer (GTAO, per-object motion blur velocity mask, heat haze, god rays, bloom) with per-stage switching |
| Procedural garden world | `src/procedural.ts` (noise + procedural PBR/alpha/flow-map textures), `src/fx-nature.ts` (volumetric-cloud sky dome & PMREM environment, wind/cloth hooks, GPU particles, waterfall & caustics shaders, SDF statue), `src/garden.ts` (shape-grammar palace/colonnade/balustrade, SDF + displacement cliffs, space-colonization blossom grove, instanced grass, ivy, banners, koi school) |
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
- **Mobile profile (v0.6.1, WebGL2):** on phones (`lowPowerRendering`) the renderer uses lighter PCSS/cloud shaders, 2×512² cascades, 256² reflections, a 1.0 pixel-ratio cap with 0.5 adaptive floor, 4-step POM, skips the GTAO/bloom/refraction passes, halves particles/grass/cliffs/grove growth, keeps characters out of the reflection pass and warms shaders in the background with `compileAsync`. The Android app is landscape-only with system-bar insets handled in `MainActivity`, and phone landscape docks the designer panel beside the stage.
- **Rendering pipeline (v0.5–v0.6, WebGL2):** three-cascade CSM shadows (`three/addons/csm`) replace the key-light shadow in every mode, with a PCSS soft-shadow shader patch; a planar `Reflector` renders the active stage into an HDR half-float target sampled by marble floors/decks and water with Fresnel weighting; the clearcoat flake shader adds micro-glints; steep parallax occlusion mapping drives the steel-plate body and scanned stone; the water shader combines refraction, flow-map foam, ripple simulation and caustics; the shared cinematic composer (`runwayPostFX.setStage` switches reflector, water material, GTAO hidden list, motion-blur root and god anchors per mode) runs `RenderPass → GTAOPass → cinematic pass (motion blur, heat haze, god rays) → UnrealBloomPass → OutputPass`. The sky dome renders a volumetric cloud deck with palette presets; scenery lives on layer 1 so reflection/refraction cameras (layer 0) skip it. Low quality and battery saving use the direct render path.
- Material patches go through a single hook pipeline so CSM, clearcoat flakes, planar reflections, parallax, leaf translucency, crowd animation and face skin matching can all coexist on one material; thumbnail rendering swaps cached CSM materials for plain clones.
- ACES Filmic tone mapping, PCF soft shadows, contact shadows, a PMREM studio environment generated once from a procedural softbox room (used by studio, boutique and thumbnail rendering), key/fill/rim lights, 360° neutral studio cyclorama (all camera angles stay inside the studio), single-draw-call shader-animated audience, pooled camera flashes, shared caches for fabric materials/patterns and shared hardware geometry, high/low character LOD, frustum culling, and explicit geometry/mesh disposal.
- Quality presets (Auto/High/Medium/Low), adaptive pixel ratio based on measured wall-clock FPS, battery-saving mode (30 FPS cap, 0.85× pixel cap, shadows off), and low-memory mode are available under **Reports → Performance & battery**.
- Graphics context loss triggers a scene rebuild while preserving UI and game state; the page pauses rendering when hidden and resumes on return.
- Saves use IndexedDB with localStorage fallback. Version-1 saves migrate automatically; legacy version-2 saves without design fields are normalized with default cotton designs that preserve their original colour, category, price and production cost. Save schema remains version 2.
- In production the service worker (`cache v9`) caches the app shell and same-origin assets on demand for offline play, including the face model, KTX2 transcoder and photoscanned runway textures fetched at runtime.
- Android: Capacitor app `com.praha.fashiontycoon`, version `0.6.1` (code 9), landscape-only (`sensorLandscape`), edge-to-edge system-bar insets handled in `MainActivity`, minSdk 24, target/compileSdk 36, branded adaptive/round/legacy icons and portrait/landscape splash screens. Native `MainActivity.onBackPressed` calls `window.__prahaHandleBack()` to return to the atelier before exiting. The bundle contains no native ABI libraries, so the APK is architecture-independent (ARM64 compatible).

## Verification

See [docs/TEST_REPORT.md](docs/TEST_REPORT.md) and [docs/PERFORMANCE.md](docs/PERFORMANCE.md) for full commands, results and limitations.

- `npm test`: **33/33 passing**.
- `npm run typecheck`: passed.
- `npm run build`: passed (production chunks: entry 90.61 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,599.61 kB; bundled `models/facecap.glb` 325 KB, `basis/` transcoder 570 KB and `textures/` photoscanned maps ~4.5 MB).
- `npm run android:sync`: passed.
- Gradle `clean assembleDebug assembleRelease --no-daemon`: **BUILD SUCCESSFUL** (220 tasks; JDK 21, Build-Tools 36.0.0).
- APK verification: package `com.praha.fashiontycoon`, label `Praha Fashion Tycoon`, versionName `0.6.1`, versionCode `9`, minSdk 24, target/compileSdk 36, launch activity `com.praha.fashiontycoon.MainActivity`, manifest `screenOrientation=sensorLandscape`, zip integrity OK; debug APK verifies with APK Signature Scheme v2 using the Android Debug certificate; release APK verifies with APK Signature Scheme v2 using the project release keystore (`CN=Praha Fashion Tycoon, OU=Mobile, O=Praha Atelier, L=Prague, C=CZ`, cert SHA-256 `4f0b7cb79c51ff2287f99dfe94ed360de841514eb7ef4c8ca93309782b0a0a91`).
  - `PrahaFashionTycoon-v0.6.1-universal-debug.apk` — 10,549,243 bytes — SHA-256 `dd04a70f8af5fcea55dfca25d931460119c07872fabfc0928ae50eef290b2363`
  - `PrahaFashionTycoon-v0.6.1-universal-release.apk` — 9,210,803 bytes — SHA-256 `b5344c353b60f86f9a0848fa208bd450da8aa8974041fa7de49df511820e28b6`
- Browser verification on this Mac (WebGL2, 1280×800 and phone 393×852): app loads with scanned face model, no console errors in Atelier, Boutique or Runway; Atelier ~48–60 FPS, Boutique ~38–55 FPS, Runway ~20–32 FPS reported in the headless test browser with adaptive pixel-ratio scaling (0.90–1.00×); the new palace-garden scenes, volumetric clouds, waterfalls, koi moats/ponds, god rays and walk cycle were inspected, with screenshots `atelier-palace-courtyard.jpg`, `boutique-palace-terrace.jpg`, `runway-palace-garden.jpg` saved in `docs/screenshots/`.
- Graphify code graph refreshed after the rebuild: 1,014 nodes, 2,679 edges, 58 communities.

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

Release signing is loaded from `android/keystore.properties` when present (local-only, gitignored) with `storeFile=keystore/praha-release.jks`, `storePassword`, `keyAlias` and `keyPassword`; the keystore lives in `android/keystore/praha-release.jks`. Without that file Gradle builds an unsigned release APK. Keep both files backed up: the same key is required to sign updates for an installed copy of the app.

Outputs:

- `android/app/build/outputs/apk/debug/app-debug.apk` (signed with the debug key, installable)
- `android/app/build/outputs/apk/release/app-release.apk` (signed release build)
- Verified delivery copies:
  - `artifacts/v0.6.1/PrahaFashionTycoon-v0.6.1-universal-debug.apk`
  - `artifacts/v0.6.1/PrahaFashionTycoon-v0.6.1-universal-release.apk`
  - `artifacts/v0.6.1/SHA256SUMS.txt`
  - `artifacts/v0.6.1/RELEASE-NOTES-v0.6.1.md`
- The APK contains no native ABI libraries, so the single universal APK is architecture-independent and ARM64-compatible.

## Deliverables

- Source code, production web build (`dist/`, rebuilt by `npm run build`)
- Gameplay screenshots in [docs/screenshots](docs/screenshots)
- Test report: [docs/TEST_REPORT.md](docs/TEST_REPORT.md)
- Performance report: [docs/PERFORMANCE.md](docs/PERFORMANCE.md)
- Release notes: [docs/RELEASE_NOTES_v0.6.1.md](docs/RELEASE_NOTES_v0.6.1.md)
- Changelog: [CHANGELOG.md](CHANGELOG.md)
- Android APKs and checksums in [artifacts/v0.6.1](artifacts/v0.6.1)
- Updated project graph locally in `graphify-out/` (regenerated with Graphify, ignored by Git)

## Known limitations

- **No Android device or emulator was available in this environment**, so APK installation, touch gameplay, hardware back button, pause/resume, WebGL context recovery and actual FPS on Android hardware are not device-verified. Gradle debug/release builds, manifest, assets, version, icon/splash resources and APK contents were verified on this Mac.
- **WebGPU was not exercised in the test browser**: it reported no `navigator.gpu`/`VideoFrame`, so the verified path is the WebGL2 fallback. The v0.5–v0.6 effects (CSM/PCSS, planar reflection, ripple simulation, refraction, GTAO/bloom post-processing, sky dome/clouds) and photoscanned/procedural garden path are enabled only on WebGL2; WebGPU initialization falls back to the standard direct render path.
- Performance numbers in `docs/PERFORMANCE.md` are measurements from this Mac's browser, not benchmark results for mid-range Android hardware.
- The photoscanned textures add ~4.5 MB to the APK; procedural fallbacks are used if a texture fails to load. The audience and scanned face remain stylised rather than photorealistic.
- **Release signing keystore is local**: `android/keystore/praha-release.jks` and `android/keystore.properties` are gitignored, so a fresh clone builds an unsigned release APK unless the keystore is copied over. The debug APK is signed with the debug keystore and installable for testing.
- Offline service-worker registration is production-only; it is skipped in the dev server and when the browser lacks the Service Worker API. A live disconnected reload was not executable in the automated browser used here (it reported no `navigator.serviceWorker`).
- **Visual quality**: the character uses a scanned morph-target head whose luminance is tinted to match the body skin material, procedural PBR eyes, strand-detailed procedural hair and a skinned body; garments have tailored collars, trims, seams, fabric maps and simulated drapes. It is still a stylized real-time result rather than a photogrammetry-grade avatar; cloth simulation covers selected drape panels (not full-skirt collision), and rigid garment pieces can still show fit artefacts in extreme poses. Automated visual inspection covered the default outfits, selected garment previews (dress, lehenga, saree, suit), the runway crowd and the phone layout; it was not a frame-by-frame QA of all 18 categories × 13 fabrics × 10 poses.
- The application has one boutique floor scene with up to four displayed collections rather than multiple separately explorable boutique interiors.
