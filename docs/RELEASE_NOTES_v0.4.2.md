# Praha Fashion Tycoon v0.4.2 — release notes

Release date: 2026-12-26 · Tag: `v0.4.2` · Status: **pre-release (release APK unsigned)**

Character face/hair pass and glitch fixes found across models and garments.

## What's fixed

### Every character face & hair
- Aligned the scanned face with the head frame (depth scale, slight slimming for female models) so forehead, hairline and hair volume line up.
- Added procedural eyebrows resting on the scanned brow ridge (thicker on male models, reacting to brow raise expressions).
- Fixed all 8 hairstyles' hairlines/caps for the scanned head: Textured Short and Clean Fade no longer read as bald; Top Knot sits on top of the crown with tighter temple strands; High Ponytail tie/strands moved to the back-top of the head; Side Braid now hugs cheek/neck/shoulder; Bob and Long Layers stay fitted.
- Slightly larger procedural eyeballs aligned with the scan eye centres.

### Garment glitches found & fixed
- **Shoulders/sleeves:** added a second shoulder cap anchored to the arm joint alongside the chest-anchored cap so raised-arm poses no longer open gaps at the shoulder on T-shirts, kurta, suit, coat, hoodie, wedding outfit.
- **Inner shirt V, collar tips, tie, sash tails & pocket panels:** corrected grid winding (they were facing backwards and culled/invisible) and scaled their UVs to the torso pattern density so pockets no longer show as pale blobs when the design has a pattern. Tie and shirt V are now properly visible in suits/jackets.
- **Suit/blazer buttons:** smaller and lighter horn buttons.
- **Hand-on-hip pose:** right hand IK target moved outside the hip so fingers no longer pierce jackets/dresses.
- **Jeans/trousers/shorts:** trousers seat now closes into a rounded crotch that overlaps the thigh tubes, removing the crotch skin wedge and skirt-like flap in poses.
- **Kurta:** rebuilt as one continuous straight knee-length tunic with mandarin collar, placket and churidar (no waist seam/crop-top + skirt split).
- **Wedding outfit (male):** removed the floating hoop of hem beads (band now computed from the actual coat hem radius) and the sash tails; male wedding keeps the structured shoulders and pocket seams.
- **Wedding outfit (female):** removed the waist knot/tails for a clean sash band.
- Hoodie kangaroo pocket, jeans/trouser guards, skirt, formal shirt, coat and dress checks passed after the fixes.

## Verification
- `npm test`: 33/33 passing · `npm run typecheck`: passed · `npm run build`: passed (entry 90.61 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,395.70 kB).
- `npm run android:sync` and Gradle `clean assembleDebug assembleRelease --no-daemon` (JDK 21, Build-Tools 36.0.0): BUILD SUCCESSFUL.
- APK: `com.praha.fashiontycoon`, versionName `0.4.2`, versionCode `6`, minSdk 24, targetSdk 36; debug APK v2-signed, release APK unsigned; zip integrity OK.
- Browser (WebGL2, phone 393×852): all 8 hairstyles inspected; male/female faces; T-shirt, Hoodie, Suit, Kurta, Wedding (male/female), Jeans, Skirt, Coat, Formal Shirt, Saree, Lehenga, Dress checked with screenshots in `docs/screenshots/`.
- Graphify graph refreshed: 796 nodes, 2,184 edges, 48 communities.

## Android APK assets

| Asset | Size | SHA-256 |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.4.2-universal-debug.apk` | 5,814,712 bytes | `02b15db50f571a0d626ee5a98989515f7067b7d9ded9aec7494b258892fb37f1` |
| `PrahaFashionTycoon-v0.4.2-universal-release-unsigned.apk` | 4,480,764 bytes | `bde54d0b8f44653ad33396c9f81d23bfadeb384432dbc1ac5c31a9ee9535f46c` |
| `SHA256SUMS.txt` | — | checksums for both APKs |

The debug APK is signed with the Android debug keystore and installable for testing; the release APK is unsigned (pre-release).

## Known limitations
- Not device-tested on Android hardware/emulator; WebGPU path not runtime-tested; live offline service-worker reload not exercised.
- The scanned face is a single neutral scan with procedural eyes/eyebrows; facial detail is still stylised rather than photorealistic.
- Cloth simulation covers selected drapes only; rigid skinned garment shells may intersect in extreme poses.
