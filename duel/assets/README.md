# Dueliverse app assets

The `.png` files here are **solid-color placeholders** (brand gold / near-black) so the
app config is buildable today. Replace each with final art at the SAME path + dimensions
before store submission — no app.json change needed if the paths stay the same.

| File | Dimensions | Used for | Notes |
|------|-----------|----------|-------|
| `icon.png` | 1024×1024 | iOS app icon + base icon | No transparency, no rounded corners (the OS masks). Full-bleed art. |
| `adaptive-icon.png` | 1024×1024 | Android adaptive icon **foreground** | Keep the logo within the center ~66% safe zone; outer ring may be cropped to a circle/squircle. Transparent background OK. Paired with `android.adaptiveIcon.backgroundColor` in app.json. |
| `splash.png` | 1242×2436 (portrait) | Launch splash | Rendered `resizeMode: "contain"` on `backgroundColor` (near-black `#141210`). A centered logo on transparent/solid works best. |

Store-listing art (NOT bundled — uploaded in the stores, see `docs/DUELIVERSE-STORE-SETUP.md`):
- iOS screenshots: 6.7" (1290×2796) and 6.5" (1242×2688); iPad 12.9" (2048×2732) since `supportsTablet` is true.
- Play: phone screenshots (min 2), 7"+10" tablet screenshots, and a **feature graphic** 1024×500.
- App icon for the stores is generated from `icon.png` by EAS/Expo; Play also needs a 512×512 hi-res icon.
