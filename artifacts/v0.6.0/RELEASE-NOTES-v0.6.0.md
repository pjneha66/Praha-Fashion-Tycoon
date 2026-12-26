# Praha Fashion Tycoon v0.6.0 — release notes

Release date: 2026-12-26 · Tag: `v0.6.0` · Status: **pre-release (release APK signed with the release keystore)**

Palace-garden worlds for all three stages (runway, atelier, boutique) with the full rendering technique set requested for the environment rebuild, plus a rebuilt walking gait.

## What's new

### Procedural garden toolkit (`src/procedural.ts`, `src/fx-nature.ts`, `src/garden.ts`)
- **Procedural textures** — deterministic PBR sets generated in code: cracked rock with strata and moss (`getRockTextureSet`), bark, wood grain, glazed barrel roof tiles, mossy valley ground and koi-pond pebbles, plus canvas alpha/sprite cards for blossoms, grass, hanging ivy, petals, mist, lantern paper, banners and four koi variants, and a flow-map generator.
- **SDF sculpting** — cliffs built from a smooth-union SDF of rock lumps with ridged crags, ledges, a ridged peak crest silhouette and displacement-mapped cracked rock; guardian lions raymarched from a smooth-union SDF on a box mesh with real depth write and sun/ambient shading.
- **Procedural architecture** — a shape-grammar system expands high-level symbols (gatehouse, wing, colonnade bay, column, screen tower, roof, window, lantern, stone lantern, banner/ivy anchors) into merged geometry per material plus a single instanced mesh for glazed roof tiles. Shared by the palace gate, cloister, marble balustrade and turned newel posts.
- **Instanced foliage** — space-colonization blossom trees with fractal trunk forks, merged bark branches and alpha-masked blossom cards with wind sway; instanced crossed-card grass fields; merged drop-curved hanging ivy cards; cloth banners with wave motion.
- **Sky & lighting** — volumetric-cloud sky dome with sun disc/halo, multi-octave billow field, directional cloud shading and palette presets (golden, ivory, rose, midnight, garden); PMREM sky environment; soft PCSS shadows shader patch; GTAO pass; UnrealBloomPass; screen-space god rays with per-stage anchors.
- **Water** — refractive water shader with Fresnel-weighted reflection and screen-space refraction, flow-map advected foam/streamlines, ripple-simulation input, caustics shader hook on pebble pond floors, koi schools in channel or ring mode.
- **Atmosphere** — GPU particle systems for drifting blossom petals, waterfall spray/mist and lantern embers; two-phase flow-map waterfall shader used for spouts and distant cliff falls.

### Runway redesign (`src/scene.ts`)
- Photoscanned courtyard paving and moss valley floor, reflective marble deck, hollow koi rills with pebble/caustics floors, flow-mapped water, ripple simulation and refraction.
- Shape-grammar palace gate and colonnade with paper windows, lanterns, banners, hanging ivy and SDF guardian lions on plinths; LED screen mounted in the screen tower.
- A real doorway in the backstage wall with open studded wooden doors, carved stone/gold surround, warm threshold lamp and a dark tunnel: models step out of the tunnel during prep and walk back inside to vanish after the show.
- Low golden-hour sun, cool sky fill, warm lantern bounce, fog and sunset sky with volumetric clouds; blossom grove, grass, cliffs with waterfalls, mist, petals/embers.

### Atelier — palace courtyard studio
- Open-air palace courtyard replaces the flat cyclorama in normal mode: polished photoscanned marble dais with gold inlays and clearcoat flakes, surrounded by a sunken koi moat (ring of koi, caustics, pebbles, ripples, planar reflection and refraction).
- Shape-grammar palace gate and cloister, glowing lanterns, banners, hanging ivy, SDF guardian lions, space-colonization blossom grove (including trees framing the gate opening), cliffs with flanking flow-mapped waterfalls and mist, grass, petals and embers; studio guests watching from the courtyard edge.
- Product photography mode still switches to the clean ivory cyclorama studio with the softbox lighting presets. Background presets (Ivory, Rose, Midnight, Garden) recolour the garden sky palette, fog, hemisphere/bounce light and exposure; lighting presets still drive key/fill/rim.

### Boutique — palace terrace boutique
- Golden-hour terrace boutique: polished photoscanned marble floor with planar reflections and clearcoat flakes, marble balustrade, flush koi pond with pebble/caustics floor, refractive water, flow-mapped falls from the palace spouts, spray, ripples and koi.
- Palace gate with the PRAHA plaque in the screen tower, SDF lion plinths, blossom grove, cliffs, cloud sky, petals and embers. Clothing racks moved to the colonnades, display plinths and mannequins restyled, counter and display table rebuilt in marble, gold and wood, marble planters with alpha-masked foliage.
- Shared composer now runs for all three modes via `RunwayPostFX.setStage` (per-stage reflector, water material, GTAO hidden list, motion-blur root, god anchors and frame strengths).

### Walk cycle fix (`src/character.ts`, `src/scene.ts`)
- Fixed feet that barely stepped and floated: the rest-pose legs were fully extended so foot-IK targets were unreachable. Gait clips now lower the hips for knee bend slack, plant and roll feet in world space (heel strike, flat stance, toe-off lift, swing arc, flat sole via ankle orientation), and `clipTime` follows the mixer time scale.
- Atelier walk speed (0.9 m/s), boutique shopper cadence and runway walk-in/walk-back stride speed are matched to the clip's natural stride so planted feet do not slide.

## Verification

- `npm test`: **33/33 passing** · `npm run typecheck`: passed · `npm run build`: passed (entry 90.61 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,599.61 kB).
- `npm run android:sync` and Gradle `clean assembleDebug assembleRelease --no-daemon` (JDK 21, Build-Tools 36.0.0): **BUILD SUCCESSFUL** (220 tasks).
- APK: `com.praha.fashiontycoon`, versionName `0.6.0`, versionCode `8`, minSdk 24, targetSdk 36; debug APK and release APK both verify with APK Signature Scheme v2 (release signer `CN=Praha Fashion Tycoon, OU=Mobile, O=Praha Atelier, L=Prague, C=CZ`, cert SHA-256 `4f0b7cb79c51ff2287f99dfe94ed360de841514eb7ef4c8ca93309782b0a0a91`); zip integrity OK.
- Browser (WebGL2, 1280×800 and phone 393×852): no console errors in Atelier, Boutique or Runway; Atelier ~48–60 FPS, Boutique ~38–55 FPS, Runway ~20–32 FPS reported in the headless test browser with adaptive pixel-ratio scaling (0.90–1.00×); walk cycle checked in side-view frame captures; new screenshots `atelier-palace-courtyard.jpg`, `boutique-palace-terrace.jpg`, `runway-palace-garden.jpg` in `docs/screenshots/`.
- Graphify graph refreshed: 1,014 nodes, 2,679 edges, 58 communities.

## Android APK assets

| Asset | Size | SHA-256 |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.6.0-universal-debug.apk` | 10,546,879 bytes | `266d6a918e3f74bb31c9c208bf8079a2a1fcf75df3b191ceb63b004c9ccc5bd4` |
| `PrahaFashionTycoon-v0.6.0-universal-release.apk` | 9,209,539 bytes | `ed1fdd24567a37b3db407129efe3aae401f91a15a1ebbfa12ae4212e9caec483` |
| `SHA256SUMS.txt` | — | checksums for both APKs |

The debug APK is signed with the Android debug keystore and installable for testing; the release APK is signed with the project release keystore (kept locally in `android/keystore/praha-release.jks` with `android/keystore.properties`, both gitignored) and can be installed or uploaded to a store.

## Known limitations
- Not device-tested on Android hardware/emulator; WebGPU path not runtime-tested. CSM, planar reflections, GTAO/bloom post-processing and refraction are WebGL2-only; the WebGPU fallback uses the direct render path.
- Cinematic post-processing (GTAO, bloom, god rays, heat haze) is disabled on Low quality and battery saving.
- Performance figures are from the shared headless Chromium browser on this Mac, not Android hardware; adaptive pixel-ratio scaling and quality presets remain available.
- Photoscanned face, audience and guests remain stylised; cloth simulation covers selected drape panels only.
- The release keystore is local (gitignored); back up `android/keystore/praha-release.jks` and `android/keystore.properties` before moving the project or publishing updates, otherwise future releases cannot be signed with the same key.
