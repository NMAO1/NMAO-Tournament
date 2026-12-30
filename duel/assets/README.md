# Dueliverse app assets

The `.png` files here are the **final branded art** — gold crossed-swords mark with a
white-hot clash flash, on a vibrant crimson↔azure field (the two duel corners) over
near-black. Regenerated from `scratchpad/mkart2.py` (SVG → Chrome headless raster).
Replace at the SAME path + dimensions if revised — no app.json change needed if paths stay.

| File | Dimensions | Used for | Notes |
|------|-----------|----------|-------|
| `icon.png` | 1024×1024 | iOS app icon + base icon | No transparency, no rounded corners (the OS masks). Full-bleed vibrant art. |
| `adaptive-icon.png` | 1024×1024 | Android adaptive icon **foreground** | Swords + clash on transparent; kept within the center ~66% safe zone. |
| `adaptive-bg.png` | 1024×1024 | Android adaptive icon **background** | Vibrant crimson/azure glow field (no swords). Wired via `android.adaptiveIcon.backgroundImage`; `backgroundColor #0b0a0c` is the fallback. |
| `splash.png` | 1242×2436 (portrait) | Launch splash | Mark + glowing "DUELIVERSE" wordmark + "WHERE LEGENDS CLASH". Rendered `resizeMode: "contain"` on `backgroundColor` `#0b0a0c` (matches the art so any letterbox is seamless). |

Store-listing art (NOT bundled — uploaded in the stores, see `docs/DUELIVERSE-STORE-SETUP.md`):
- iOS screenshots: 6.7" (1290×2796) and 6.5" (1242×2688); iPad 12.9" (2048×2732) since `supportsTablet` is true.
- Play: phone screenshots (min 2), 7"+10" tablet screenshots, and a **feature graphic** 1024×500.
- App icon for the stores is generated from `icon.png` by EAS/Expo; Play also needs a 512×512 hi-res icon.
