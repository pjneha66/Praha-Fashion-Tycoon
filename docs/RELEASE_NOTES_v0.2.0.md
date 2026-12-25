# Praha Fashion Tycoon v0.2.0 — Release Notes

Release date: 2026-12-25
Tag: `v0.2.0`
Branch: `feature/fashion-tycoon-roadmap`

> **Release status: v0.2.0 release candidate (GitHub pre-release).** Android release signing is not configured in this repository. The installable APK below is debug-key signed; the release APK is an unsigned release candidate. See **Android artifacts** and **Known limitations**.

## Highlights

v0.2.0 turns the v0.1.0 Three.js prototype into a complete offline 3D fashion-business simulator while preserving the original simulation, the 13 baseline tests and existing v1/v2 saves.

- **Procedural character engine** — stylized rounded bodies with a skinned `THREE.SkinnedMesh` torso, 18-bone hierarchy, detailed eyes/eyebrows/nose/lips/ears, 8 hairstyles, 8 skin tones, hair/eye colours, height/shoulder/chest/waist/hip/leg controls, hands, 5 footwear styles, 6 accessories, 10 animations with crossfades, two-bone IK and facial expressions.
- **Procedural garment engine for 18 categories** — T-shirts, Polo shirts, Formal shirts, Jeans, Trousers, Shorts, Hoodies, Jackets, Blazers, Suits, Coats, Dresses, Skirts, Sarees, Kurtas, Lehengas, Wedding outfits and Sportswear. Distinct silhouettes, necklines/collars, sleeves, fit, length, thickness, seams, pockets, buttons, zippers, belts, embroidery, patterns, layered pieces and drapes.
- **13 fabric materials** — Cotton, Silk, Denim, Wool, Leather, Linen, Polyester, Velvet, Satin, Chiffon, Georgette, Knitted and Lace, with cached PBR `MeshPhysicalMaterial` parameters, procedural pattern canvas textures and per-fabric normal maps.
- **10 procedural patterns** with scale, rotation, spacing, colour and placement controls plus custom brand logo placement.
- **Interactive designer** — live 3D preview, undo/redo, garment/fabric/pattern selectors, body measurements, accessories, live manufacturing cost, recommended retail price, profit margin, quality/demand/returns/brand positioning/demographic/runway metrics, save/redesign/duplicate/launch, camera views and product photography mode.
- **Real product thumbnails** — collections cards render the actual procedural outfit locally with a dedicated WebGLRenderer (cached, max 48 thumbs).
- **Runway engine** — up to four models wearing the player's actual stocked designs, choreography, audience, moving spotlights/beams, pooled camera flashes, backstage preparation, PRAHA signage, automatic cinematic camera and manual orbit mode. Paid shows feed reputation, buzz, interest and demand.
- **Business integration** — the same `GarmentDesign` drives studio geometry, catalogue thumbnails, boutique/runway models, fabric usage, complexity, production time, material cost, quality, demand, pricing, returns, brand positioning and runway appeal. Opening the day handles sales, returns/restocking, buzz decay and reconciled cash flow.
- **Rendering and performance** — lazy-loaded Three.js scene chunk, ACES tone mapping, PCF soft shadows, contact shadows, environment lighting, instanced audience, pooled effects, shared fabric/hardware caches, character LOD, quality presets, adaptive pixel ratio, battery-saving mode, low-memory mode, context-loss recovery and explicit disposal.
- **Offline and Android** — IndexedDB save with localStorage fallback and automatic v1/legacy-v2 migration; production-only service-worker registration with app-shell/on-demand caching; Capacitor 8.7.2 Android app with branded icons/splash, native back-button hook, responsive layout for portrait and landscape, and per-project version `0.2.0` (versionCode 2).

## Fixed in this release

- Corrected outward triangle winding for lofted/limb garment geometry so shells render visibly.
- Reworked hair shells and torso skin/garment offsets to prevent hair covering the face and torso clothing clipping.
- Raised logo decals above front plackets and moved runway signage in front of backstage curtains so both are legible.
- Replaced summed animation-delta FPS with wall-clock frame timing for accurate diagnostics.
- Re-applied quality/battery settings and recovery notices after context-loss rebuilds.
- Added missing production service-worker registration in `src/main.ts` (previously the worker file existed but was never registered), with safe fallback when `navigator.serviceWorker` is absent.
- Removed an undefined-texture parameter warning from Three.js material creation.

## Save compatibility

- Save key remains `praha-fashion-tycoon-v2` with schema version 2.
- Existing v1 saves migrate automatically.
- Legacy v2 products without design fields are normalized to sensible cotton/solid/tailored designs that preserve their category, colour, price, cost, stock and progress.
- New fields: `Product.design`, `GameState.buzz`, `DailyReport.returns`.
- Legacy save entries are retained; invalid saves are rejected before writing.

## Android artifacts

All files are attached to the GitHub release and included under `artifacts/v0.2.0/` in the repository.

| File | Size | Signing | SHA-256 |
| --- | --- | --- | --- |
| `PrahaFashionTycoon-v0.2.0-universal-debug.apk` | 5,202,639 bytes (5.0 MB) | Android Debug certificate, APK Signature Scheme v2 — installable for testing | `b2283bbebe25662970c165892a479a6a6d5b7a3cc6f069a974a5f771d704dafb` |
| `PrahaFashionTycoon-v0.2.0-universal-release-unsigned.apk` | 3,903,270 bytes (3.7 MB) | **Unsigned** — release candidate; must be signed before production distribution | `19d34ed72c1d3b7c6725b3c0fa7891758692a6c9a0fe7f0600ae7e502a6543f4` |
| `SHA256SUMS.txt` | 269 bytes | Checksum manifest | — |

- Application label: **Praha Fashion Tycoon**
- Package ID: `com.praha.fashiontycoon`
- Version name / code: `0.2.0` / `2`
- minSdk 24 (Android 7.0), target/compileSdk 36
- Launch activity: `com.praha.fashiontycoon.MainActivity`
- Architecture: single universal APK; no native `lib/` entries, so architecture-independent and compatible with ARM64 devices. No separate ABI split APK was built because the project contains no native libraries.
- Bundled web assets and service worker match the final production build.
- APK zip integrity checked with `unzip -t`; debug signature verified with `apksigner` using the Android Debug certificate (`CN=Android Debug, O=Android, C=US`, RSA 2048, certificate SHA-256 `a53d74dfa98791d05692866614ddb0bab8600d32f7b770956e6e8268f1196060`).
- Checksum verification: run `shasum -a 256 -c SHA256SUMS.txt` from `artifacts/v0.2.0/`.

## Verification summary

- `npm ci`: 118 packages installed from lockfile, 0 vulnerabilities.
- `npm test`: **33/33 passing** (13 baseline + 20 new).
- `npm run typecheck`: passed.
- `npm run build`: passed. Final production chunks: entry JS 91.29 kB (gzip 29.73 kB), CSS 24.27 kB (gzip 5.72 kB), worker 27.03 kB, lazy scene 1,203.01 kB (gzip 326.61 kB).
- `npm run android:sync`: passed.
- Gradle `clean assembleDebug assembleRelease --no-daemon` with JDK 21 / Build-Tools 36.0.0: **BUILD SUCCESSFUL**.
- `aapt`, `apksigner`, `unzip -t`, and asset hash comparisons passed as described in `docs/TEST_REPORT.md`.
- Production preview loaded on WebGL2 at `http://localhost:4173/` (56–60 FPS on this Mac, no uncaught script errors).
- Service-worker cache logic verified with a mocked CacheStorage/fetch VM harness (8 checks passed).
- Project graph refreshed with Graphify: **650 nodes, 1,800 edges, 37 communities**.

## Installation

### Web / offline

1. Run `npm ci` then `npm run build` and serve `dist/` (for example `npm run preview`) or deploy the production build over HTTPS.
2. In production, the service worker registers and caches the app shell/assets for offline use.
3. Existing saves load automatically from IndexedDB/localStorage; no manual migration step is needed.

### Android

- **Easy test install:** install `PrahaFashionTycoon-v0.2.0-universal-debug.apk` on an Android 7.0+ device (allow installation from unknown sources). It is debug-signed and works standalone.
- **Release candidate:** `PrahaFashionTycoon-v0.2.0-universal-release-unsigned.apk` is unsigned and cannot be installed until signed with your release key (`apksigner sign --ks <your-keystore> ...`) or re-built with a signing config.

### Rebuild locally

```sh
npm ci
npm test
npm run build
npm run android:sync
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export ANDROID_USER_HOME="$PWD/.android-user"
export GRADLE_USER_HOME="$PWD/.gradle-user"
cd android && ./gradlew clean assembleDebug assembleRelease --no-daemon
```

Gradle 8.14.3 fails on the host's default JDK 27 (`Unsupported class file major version 71`); JDK 21 is required. Build-Tools 36.0.0 is pinned in Gradle config.

## Known limitations

- **No physical Android device or emulator testing was possible in this environment.** The SDK contains no emulator system image and `adb` previously failed with `ADB server didn't ACK`. Therefore installation on hardware, touch gameplay, hardware back button, pause/resume, WebGL context recovery and actual FPS on Android devices are not device-verified. Build output, manifest, version, assets, launch activity, signature and integrity were verified from the APKs.
- **WebGPU path is unverified at runtime.** The test browser exposed no `navigator.gpu`/`VideoFrame`; verified rendering uses WebGL2. WebGPU initialization/fallback code is implemented.
- **Live disconnected service-worker reload was not verifiable in the automated browser**, which reported no `navigator.serviceWorker`. Registration code builds and is safely skipped when unsupported; cache behavior was validated with a mocked harness.
- **Android release signing is not configured.** The release APK is unsigned; the debug APK is signed with the Android Debug certificate.
- Performance measurements are from this Mac's browser, not Android hardware.
- Characters and garments are stylized procedural geometry, not photorealistic scanned assets; facial animation blends transforms rather than morph targets/blendshapes. The boutique has one explorable floor showing up to four collections.
- Some main-thread pauses can occur when generating a complex new garment combination for the first time.
