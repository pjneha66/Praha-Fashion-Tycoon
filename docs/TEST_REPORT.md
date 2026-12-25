# Test Report — Praha Fashion Tycoon v0.2.0

Date: 2026-12-25
Environment: macOS (Apple Silicon host), Node.js v22.23.2, npm 10.9.8, TypeScript 7.1.2, Vite 7.3.8, Three.js 0.180.0, Capacitor 8.7.2, OpenJDK 21.0.13.1, Gradle 8.14.3, Android Build-Tools 36.0.0, compile/target SDK 36, min SDK 24.

## 1. Commands run

| Command | Result |
| --- | --- |
| `npm ci --cache "$TMPDIR/praha-fashion-tycoon-npm-cache"` | Passed — 118 packages installed from lockfile, `npm audit` reported 0 vulnerabilities |
| `npm test` | Passed — 33 tests, 33 passed, 0 failed, 0 skipped |
| `npm run typecheck` | Passed (`tsc --noEmit`, strict) |
| `npm run build` | Passed — production bundle written to `dist/` |
| `npm run android:sync` | Passed — latest `dist/` copied into Android assets and Capacitor config updated |
| `./gradlew clean assembleDebug assembleRelease --no-daemon` | **BUILD SUCCESSFUL** (JDK 21, Build-Tools 36.0.0) |
| `./gradlew assembleDebug assembleRelease --no-daemon` (final rebuild after service-worker fix) | **BUILD SUCCESSFUL** |
| Production preview (`npm run preview -- --port 4173`) | Page loaded, WebGL2 scene rendered at 56–60 FPS, no uncaught script errors |

No tests were deleted or skipped. The 13 baseline tests were retained alongside 20 new tests.

## 2. Automated test suites

| Suite | Tests | Result | Coverage summary |
| --- | --- | --- | --- |
| `test/sim.test.ts` (baseline) | 7 | Pass | Design/production accounting, immutable actions, daily finance reconciliation, invalid-action rejection, runway/expansion progression, seasons/trends/validation, v1 migration |
| `test/save.test.ts` (baseline) | 3 | Pass | Existing localStorage v1 upgrade, localStorage fallback when IndexedDB fails, invalid-state rejection |
| `test/simulation.test.ts` (baseline) | 3 | Pass | Ten-year deterministic simulation, Worker request handler, Worker runner and local fallback |
| `test/fashion.test.ts` | 4 | Pass | 18 garments / 13 fabrics / 10 patterns attributes, legacy economics preservation, business effects of design choices, normalization of pattern placement and logo options |
| `test/garments.test.ts` | 5 | Pass | 18 distinct geometry fingerprints, finite bounds, male/female fit and measurement scaling, real geometry/part changes from customization, 13 distinct PBR fabric materials, special silhouettes |
| `test/character.test.ts` | 5 | Pass | Skinned rig/face/hands/footwear/outfit, hair/skin/body/footwear variation, accessory visibility and expressions, all 10 animation clips with crossfades, two-bone IK and pose usage |
| `test/business.test.ts` | 6 | Pass | Rich design into launch/production/pricing, redesign and duplicate, demand effects, returns restocking and accounting, runway reputation/buzz differences, legacy v2 save normalization |
| **Total** | **33** | **33 pass / 0 fail** | |

Test output durations were sub-second overall (~0.5–0.8 s wall time depending on cache state). The earlier Three.js material warning for an undefined `map` parameter was fixed by omitting absent material maps; the final test run is warning-free.

## 3. Production build

Final build output (`npm run build`):

| File | Size | Gzip |
| --- | --- | --- |
| `dist/index.html` | 0.69 kB | 0.41 kB |
| `dist/assets/index-ySc447YV.css` | 24.27 kB | 5.72 kB |
| `dist/assets/index-iznjYsM9.js` | 91.29 kB | 29.73 kB |
| `dist/assets/simulation.worker-MmMu0yNE.js` | 27.03 kB | — |
| `dist/assets/scene-CemxsHXs.js` | 1,203.01 kB | 326.61 kB |

Vite warns that the lazy-loaded Three.js scene chunk exceeds 500 kB uncompressed; it is deliberately split from the entry bundle and gzip-compressed to ~327 kB.

## 4. Browser and gameplay verification

Performed on this Mac's browser against the Vite app on WebGL2 (no `navigator.gpu`/`VideoFrame` available; WebGPU path not runtime-exercised):

- **3D rendering**: atelier, boutique and runway scenes render; final production preview reported WebGL2, 1.00× pixel ratio and 56–60 FPS on the initial screen with no uncaught script errors.
- **Designer**: live updates for garment category, fabric, colour, pattern, pattern placement/scale/rotation/spacing, logo text/colour/placement, embroidery, belt, pockets and fit; undo/redo; save; launch; recommendation, margin, cost, fabric usage, demand and runway metrics update.
- **Collections**: cards hydrate with locally rendered thumbnails of the actual designed outfit (`loaded: true`), produce/reprice/edit/duplicate flows exercised.
- **Boutique**: shared garment models and racks appear in the boutique scene.
- **Runway**: paid show executed and scored (`show scored 53/100: +15 reputation and +20 customer interest`); cash, reputation and buzz updated according to the simulation. Free preview and manual/auto cinematic camera modes exercised.
- **Business/day cycle**: opening the day produced sales and reconciled cash (`Day 1: 13 garments sold · $1,696 revenue · $1,556 operating cash flow`).
- **Reports/settings**: reports render; quality, battery-saving, low-memory and diagnostic settings work; synthetic WebGL context loss triggered scene rebuild/recovery without losing UI state.
- **Model and presentation**: male/female body switching, measurements, skin/hair/footwear/accessory changes, male run pose with sunglasses, all four camera view toggles (front/side/rear/360°), background/lighting/photo mode.
- **Navigation**: tab navigation, browser history back/forward, and the `window.__prahaHandleBack` native hook return-to-designer behavior tested.
- **Responsive layout**: 393 px viewport (`innerWidth 393`, `scrollWidth 393`, horizontal overflow 0) and 1024 px (`innerWidth 1024`, columns 592 px / 390 px, overflow 0).
- **Save/load**: IndexedDB primary with localStorage fallback and v1/legacy-v2 migration covered by automated tests; live saves persisted during browser checks.

### Service-worker / offline checks

- Added production-only registration in `src/main.ts` (`import.meta.env.PROD`, guarded by `'serviceWorker' in navigator`) because the worker file previously existed without registration.
- The automated browser (Safari 17.6 user agent) reported `window.isSecureContext === true` but `'serviceWorker' in navigator === false`, so a live registration/offline reload could not be performed there. This remains an unverified live-browser path.
- The service-worker script itself was exercised with a VM harness using mocked `CacheStorage`, `fetch`, and service-worker events. All 8 checks passed: handler registration, clean activation, same-origin-only app-shell caching, offline navigation fallback to the cached shell, offline cached subresource serving, ignoring non-GET requests, ignoring cross-origin requests, and offline navigation fallback to the root shell for an uncached route.
- `public/service-worker.js` is byte-identical to the file bundled in both APKs.

## 5. Android build and APK verification

Gradle was run with JDK 21:

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export ANDROID_USER_HOME="$PWD/.android-user"
export GRADLE_USER_HOME="$PWD/.gradle-user"
```

Toolchain: Gradle 8.14.3, Android Gradle Plugin 8.13.0, Build-Tools 36.0.0, compileSdk/targetSdk 36, minSdk 24. The machine's default JDK 27 fails Gradle's SDL with `Unsupported class file major version 71`; JDK 21 is required. Build-Tools 36.0.0 is pinned in `android/app/build.gradle` and the root `subprojects` block because the SDK directory is not writable for auto-installing 35.0.0.

APK verification with `aapt`, `apksigner`, and `unzip`:

| Property | Debug APK | Release APK |
| --- | --- | --- |
| File | `PrahaFashionTycoon-v0.2.0-universal-debug.apk` | `PrahaFashionTycoon-v0.2.0-universal-release-unsigned.apk` |
| Size | 5,202,639 bytes (5.0 MB) | 3,903,270 bytes (3.7 MB) |
| SHA-256 | `b2283bbebe25662970c165892a479a6a6d5b7a3cc6f069a974a5f771d704dafb` | `19d34ed72c1d3b7c6725b3c0fa7891758692a6c9a0fe7f0600ae7e502a6543f4` |
| Package | `com.praha.fashiontycoon` | `com.praha.fashiontycoon` |
| Application label | `Praha Fashion Tycoon` | `Praha Fashion Tycoon` |
| Version name / code | `0.2.0` / `2` | `0.2.0` / `2` |
| minSdk / targetSdk / compileSdk | 24 / 36 / 36 | 24 / 36 / 36 |
| Launch activity | `com.praha.fashiontycoon.MainActivity` (MAIN/LAUNCHER, exported) | same |
| Native ABI libraries | none (`lib/` absent) — architecture-independent, ARM64-compatible | none |
| Signing | Verifies: APK Signature Scheme v2, 1 signer, `CN=Android Debug, O=Android, C=US`; RSA 2048; cert SHA-256 `a53d74dfa98791d05692866614ddb0bab8600d32f7b770956e6e8268f1196060` | Unsigned (release candidate): `apksigner verify` reports `DOES NOT VERIFY — Missing META-INF/MANIFEST.MF` as expected |
| Zip integrity (`unzip -t`) | No errors | No errors |

- Bundled web assets match the final `dist/` hashes (`index-iznjYsM9.js`, `index-ySc447YV.css`, `scene-CemxsHXs.js`, `simulation.worker-MmMu0yNE.js`).
- Bundled `assets/public/service-worker.js` SHA-256 matches `public/service-worker.js`.
- No native ABI split APK was built because the Capacitor project contains no native libraries; the single universal APK is the supported artifact and is compatible with ARM64 devices.
- Checksums file: `artifacts/v0.2.0/SHA256SUMS.txt`.

## 6. Not verified / limitations

- **No physical Android device or emulator run.** The SDK has no emulator system image, and `adb devices -l` previously failed with `ADB server didn't ACK`. Therefore APK installation, touch gameplay, native hardware back button, pause/resume, WebGL context recovery and on-device FPS are not device-verified. Manifest, assets, signature, version, launch activity and build completion are verified from the APKs.
- **WebGPU runtime not exercised.** The test browser exposed no `navigator.gpu`/`VideoFrame`; verified rendering is WebGL2. The WebGPU initialization and fallback path exists in `src/scene.ts`.
- **Live disconnected service-worker reload not verified in the automated browser** because it exposed no `navigator.serviceWorker`. Service-worker logic was mocked and validated separately; production registration code builds and is bypassed safely when the API is absent.
- **Release signing key not present.** Release APK is unsigned. Debug APK is installable using the Android Debug certificate; it is not a signed production release.
- Performance measurements are from this Mac's browser, not Android hardware.
- `npm ci` reported 0 vulnerabilities; a separate `npm audit` run was not necessary.
