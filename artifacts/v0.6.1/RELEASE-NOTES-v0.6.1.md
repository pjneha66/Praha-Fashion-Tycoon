# Praha Fashion Tycoon v0.6.1 — release notes

Release date: 2026-12-26 · Tag: `v0.6.1` · Status: **pre-release (release APK signed with the release keystore)**

Mobile performance pass, landscape-only Android app and edge-to-edge safe-area fixes.

## What's new

### Mobile performance profile (`lowPowerRendering`, auto-detected on Android/iOS phones)
- Lighter shaders: PCSS soft shadows use 5 blocker + 8 filter taps instead of 12 + 16; the sky dome uses a reduced cloud field (2 fbm octaves, no billow layer, 2 cloud samples) and fewer sphere segments; parallax occlusion mapping drops to 4 steps.
- Smaller render targets: CSM uses 2 cascades at 512² (from 3 × 1024²); planar reflection buffer 256² (192² on low quality); pixel-ratio cap 1.0 (High 1.25, Low 0.85) with a 0.5 adaptive floor and a 32 FPS adaptation target.
- Fewer extra scene passes: GTAO, bloom and the refraction capture pass are skipped on phones; the cinematic pass (god rays, heat haze, vignette) and planar reflection remain. Water falls back to the reflection-only Fresnel path.
- Lighter world: ripple simulation grid 40×200, particle counts ×0.45, instanced grass ×0.45, koi ×0.6, cliff mesh resolution 55%, blossom-grove growth cut to 64 attractors / 170 nodes / 40 iterations, and characters/garments live on layer 1 so the reflection pass skips their skinned draw calls.
- Background shader warm-up: after mount, `renderer.compileAsync(scene, camera)` runs inside `requestIdleCallback` so switching to Boutique/Runway does not stall the WebView compiling shaders.

### Landscape-only Android app and edge-to-edge layout
- `AndroidManifest.xml`: `MainActivity` now uses `android:screenOrientation="sensorLandscape"` — the app launches and stays in landscape (no portrait).
- `MainActivity.java`: handles Android 15+ edge-to-edge system bar/display-cutout insets by padding the WebView container, sets light status/navigation bar icons and a paper-coloured window background, so the HUD no longer sits under the status bar.
- Phone landscape layout (CSS): under 960 px width in landscape with ≤600 px height the designer panel docks to the right side as a side panel, so the 3D stage keeps the full height instead of being squeezed above a bottom sheet. Safe-area CSS padding added for notch/cutout devices.

## Verification

- `npm test`: **33/33 passing** · `npm run typecheck`: passed · `npm run build`: passed.
- `npm run android:sync` and Gradle `clean assembleDebug assembleRelease --no-daemon` (JDK 21, Build-Tools 36.0.0): **BUILD SUCCESSFUL** (221 tasks).
- APK: `com.praha.fashiontycoon`, versionName `0.6.1`, versionCode `9`, minSdk 24, targetSdk 36, manifest `screenOrientation=sensorLandscape` (0x6); debug and release APKs verify with APK Signature Scheme v2 (release signer cert SHA-256 `4f0b7cb79c51ff2287f99dfe94ed360de841514eb7ef4c8ca93309782b0a0a91`).
- Browser checks (WebGL2): landscape phone 852×393 shows the side-panel layout with full-height stage, Atelier/Boutique/Runway all load with no console errors; the mobile low-power profile activates on the phone UA and still renders the palace courtyard, textured water and clouds; desktop 1280×800 keeps the full-quality path unchanged.

## Android APK assets

| Asset | Size | SHA-256 |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.6.1-universal-debug.apk` | 10,549,243 bytes | `dd04a70f8af5fcea55dfca25d931460119c07872fabfc0928ae50eef290b2363` |
| `PrahaFashionTycoon-v0.6.1-universal-release.apk` | 9,210,803 bytes | `b5344c353b60f86f9a0848fa208bd450da8aa8974041fa7de49df511820e28b6` |
| `SHA256SUMS.txt` | — | checksums for both APKs |

## Known limitations
- Not device-tested on Android hardware in this environment; mobile improvements are verified in Chromium phone emulation and by code path inspection, not on the physical device.
- On phones, GTAO, bloom and refractive water capture are disabled for performance; koi remain in the pond/streams and water still shows planar reflections and ripples, but refraction is desktop-only.
- Release signing uses the local gitignored keystore (`android/keystore/praha-release.jks` + `android/keystore.properties`); back it up before publishing updates.
