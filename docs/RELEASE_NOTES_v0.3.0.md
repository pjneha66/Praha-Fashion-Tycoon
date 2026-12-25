# Praha Fashion Tycoon v0.3.0 — release notes

Release date: 2026-12-26 · Tag: `v0.3.0` · Status: **pre-release (release APK unsigned)**

## What's new

### Character rebuild
- Continuous skinned torso, arms and legs with shoulder dome caps, sculpted hands/fingers/nails, five footwear types with extruded soles, accessories and retuned fashion proportions (1.8 m base).
- **Scanned morph-target face**: the Face Cap head model (2,694 vertices, 52 ARKit blendshapes, KTX2 albedo) from the Three.js examples is bundled and loaded through GLTFLoader + Meshopt + KTX2, normalised to the rig by eye distance, and drives blinking and the five expressions through `morphTargetInfluences`. Procedural head remains as fallback.
- Reworked hair engine: raised crown caps plus continuous curved hair volumes, buns, ponytails, curls and braids with procedural strand albedo/normal maps and subtle movement.
- Foot-lock IK and reworked walk/run/runway gait parameters; arm IK for pose, examine and shopping; crossfaded animation clips.

### Garment and fabric rebuild
- Tailored garment builders for all 18 categories: reprojected necklines (fixed collapsed bodices), sleeveless bodice taper, classic shirt/mandarin/lapel/shawl/hood/turtleneck/off-shoulder/halter collars, articulated sleeves with cuffs, trousers with waistbands, fly, belt loops and pockets, layered flared skirts, sewn pockets, plackets, buttons, zippers, belts, embroidery beads and logo decals.
- 13 fabrics with 512 px procedural weave/pattern albedo textures, stronger normal maps, tuned roughness/sheen/clearcoat and reduced moiré.

### Studio, runway and UI
- Neutral 360° cyclorama studio with softbox-style key/fill/rim lighting, contact shadows, portrait and close-up camera presets.
- Redesigned luxury runway hall: art-deco portal, LED brand screen, truss and moving-head beams, instanced detailed audience, photographer pit with flashes, backstage dressing room with vanity mirrors/bulbs and garment rail, cinematic tracking camera.
- Mobile-first designer: compact bottom sheet (Garments / Fabric / Color & print / Fit / Model / Pricing) with the 3D stage kept visible on phones; desktop layout unchanged.

### Preserved
- Business simulation, boutiques, collections, finances, progression and save schema (version 2) are unchanged; all 33 automated tests pass.
- `src/fashion.ts`, `src/sim.ts`, `src/save.ts`, `src/simulation.ts` untouched.

## Verification

- `npm test`: 33/33 passing · `npm run typecheck`: passed · `npm run build`: passed · `npm run android:sync`: passed.
- Gradle `clean assembleDebug assembleRelease --no-daemon` (JDK 21, Build-Tools 36.0.0): BUILD SUCCESSFUL.
- APK verification: `com.praha.fashiontycoon`, versionName `0.3.0`, versionCode `3`, minSdk 24, targetSdk 36; debug APK v2-signed, release APK unsigned; zip integrity OK.
- Browser checks (WebGL2, 1280×800 and 393×852): no console errors on load, 56–60 FPS reported, screenshots captured in `docs/screenshots/`.
- Graphify graph refresh: 769 nodes, 2,130 edges, 43 communities.

## Android APK assets

| Asset | Size | SHA-256 |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.3.0-universal-debug.apk` | 5,806,416 bytes | `6027b09f44656480f02f86b139c36ffde2965139a51e3ba78c6993cec86af4e4` |
| `PrahaFashionTycoon-v0.3.0-universal-release-unsigned.apk` | 4,473,252 bytes | `627184d24db95e33a2c7ed84cc3f5b6d7c394c7b10c96bba0fc4942daf71c2e3` |
| `SHA256SUMS.txt` | — | checksums for both APKs |

The debug APK is signed with the Android debug keystore and is installable for testing. The release APK is unsigned because release signing is not configured; it is published as a pre-release release candidate.

## Known limitations

- Not device-tested on Android hardware/emulator; APK build, manifest, assets, version and signature verified on this Mac.
- WebGPU path not runtime-tested (browser exposes no `navigator.gpu`/`VideoFrame`); WebGL2 fallback verified.
- Offline service-worker live disconnected reload not exercised in the automated browser; cache name bumped to v3.
- Visual quality: scanned head + procedural hair/body and tailored procedural garments remain a stylised real-time result rather than photogrammetry-grade production assets; skin tones tint a single scan map; fit/clipping artefacts can appear in extreme poses. Automated visual checks covered front/side/rear/portrait, selected garments, runway and mobile layout, not every combination of 18 garments × 13 fabrics × 10 poses.
