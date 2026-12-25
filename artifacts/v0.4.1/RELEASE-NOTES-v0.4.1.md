# Praha Fashion Tycoon v0.4.1 — release notes

Release date: 2026-12-26 · Tag: `v0.4.1` · Status: **pre-release (release APK unsigned)**

Follow-up fixes for hair shape, exposed skin in outfits and the runway show.

## Fixes

### Hair
- Long hair no longer forms two stiff front slabs: the hair volume now hugs the head, frames the face and falls behind the shoulders with a tapered back mass and fine strand geometry.
- Bob tightened around the jaw; hair cap crown volume adjusted to blend with the scanned head.
- Removed floating forehead wisps; hair highlights use the PMREM studio environment and anisotropy.

### Skin showing through clothes
- Added a high-waisted base-legging hip piece so T-shirts, polos, hoodies, jackets and coats no longer show a skin gap at the crotch/waist between the per-leg leggings.
- Wider non-collared neck openings and shoulders (crew/scoop/sweetheart/v-neck) so dress and blouse bodices cover the shoulders with real straps instead of reading as strapless; sweetheart/scoop/v-neck drops were reduced for a more modest neckline.
- Shoulder caps on sleeves are now anchored to the chest and sized to bridge torso and sleeve, removing the skin holes at the shoulders on T-shirts and other sleeved garments while keeping the natural shoulder line.
- Dress bodice/skirt overlap kept from v0.4; dress sash knot removed so no pale blob appears at the waist.

### Saree / Lehenga cloth drapes
- Saree rebuilt visually: the front centre pleat now hugs the skirt instead of floating like a board; the pallu is a clean diagonal drape across the chest with a simulated tail falling behind the right shoulder.
- Lehenga dupatta slimmed and brought closer to the body; simulated tails keep pinned body-contact rows and only flow after the shoulder.
- Drapes support `simulatePinRows`, so the portion draped over the body stays glued in place while the trailing end simulates.

### Face skin matching
- Face material now compensates for the body's skin albedo map attenuation and uses a contrast-preserving luminance curve clamped to the body albedo ceiling, so pale and dark skin tones match neck/arms without blowing out to grey-white under spotlights.
- Body and face skin share roughness 0.58, lower sheen and envMapIntensity 0.5 for more natural skin under studio and runway lights.

### Runway complete
- Backstage: models now stand in front of the vanity counters (no clipping through desks), vanity mirrors use a lit mirror texture, desks have grounded cabinets, wider prep spacing.
- Removed the press barrier rail that crossed in front of the models during pose and walk shots; photographer pit moved to the front sides with smaller cameras/tripods so the camera corridor stays clear.
- New cinematic camera choreography: prep crane down the runway centre, aspect-aware framing for portrait phones, tracking walkback shot following the model to the backstage, lower exposure and rebalanced spotlights to stop pale outfits blowing out.
- Audience shader polish: smaller hands tucked over the lap, gentler clapping motion and better hair coverage on seated figures (still a single draw call).

## Verification
- `npm test`: 33/33 passing · `npm run typecheck`: passed · `npm run build`: passed (entry 90.61 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,395.67 kB).
- `npm run android:sync` and Gradle `clean assembleDebug assembleRelease --no-daemon` (JDK 21, Build-Tools 36.0.0): BUILD SUCCESSFUL.
- APK: `com.praha.fashiontycoon`, versionName `0.4.1`, versionCode `5`, minSdk 24, targetSdk 36; debug APK v2-signed, release APK unsigned; zip integrity OK.
- Browser checks (WebGL2, phone 393×852 and desktop): 60 FPS; verified mobile T-shirt (no crotch/shoulder gaps, natural hair), portrait skin match, redesigned saree/lehenga, runway prep/pose/walkback on phone, 60 FPS.
- Graphify graph refreshed: 796 nodes, 2,184 edges, 47 communities.

## Android APK assets

| Asset | Size | SHA-256 |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.4.1-universal-debug.apk` | 5,814,668 bytes | `b91e3a2230bb4a56eb589ad46bebb902cd3ae013212a141988ff6844b70bbe30` |
| `PrahaFashionTycoon-v0.4.1-universal-release-unsigned.apk` | 4,480,636 bytes | `3eac9812b7fdcb98b113e755fd7110fcebb624104f25b7578bc8184f94547d4c` |
| `SHA256SUMS.txt` | — | checksums for both APKs |

The debug APK is signed with the Android debug keystore and installable for testing; the release APK is unsigned (pre-release).

## Known limitations
- Not device-tested on Android hardware/emulator; WebGPU path not runtime-tested; live offline service-worker reload not exercised.
- Cloth simulation covers selected draped panels (dress drape, saree pallu, lehenga dupatta, wedding veil), not full-skirt collision; rigid garment shells remain skinned geometry.
- Scanned face is a neutral skin scan tinted to the body skin colour with procedural eyes; facial detail such as eyebrows is subtle on very fair skin tones.
- Visual checks covered captured scenarios, not every combination of 18 garments × 13 fabrics × 10 poses.
