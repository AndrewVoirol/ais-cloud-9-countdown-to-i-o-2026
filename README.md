![Cloud 9 — initial state](screenshots/initial-state.png)

# Cloud 9: Countdown to I/O 2026

A WebGL scroll experience counting down to Google I/O 2026. Descend through parallax cloud layers to reveal a live countdown timer — all rendered in the browser with React Three Fiber.

## The Vision

![Inspiration](screenshots/inspiration.png)

"Cloud 9" as in *on cloud nine with excitement*. The number dissipates into volumetric cloud layers as you scroll-descend toward Shoreline Amphitheatre, with light diffusing through the clouds and catching the colors of the sky.

## States

![Mid-flight — descending through the clouds](screenshots/mid-flight.png)

![Countdown reveal — live timer](screenshots/countdown-reveal.png)

## Quick Start

Requires Node.js ≥ 18.

```bash
git clone https://github.com/andrewvoirol/cloud-9-countdown-to-io-2026.git
cd cloud-9-countdown-to-io-2026
npm install
npm run dev
```

## How It Works

Scroll to descend through four parallax cloud layers. Each moves at a different speed — back clouds barely drift, front clouds rush past — creating physical depth. The countdown number fades and scales as you push through, and a cinematic reveal at the bottom shows a live D:H:M:S timer to I/O kickoff.

The cloud layers use a custom GLSL shader for luminance-based alpha (dark pixels = transparent) with subtle UV displacement for atmospheric drift. Each layer also has per-frame horizontal sinusoidal motion at different speeds.

## Tech Stack

| Layer | Tech |
|-------|------|
| Framework | Next.js 15 |
| 3D | React Three Fiber + Drei |
| Shaders | Custom GLSL (cloud blend + drift) |
| Post-processing | Bloom + Vignette |
| Styling | Tailwind CSS 4 |
| Font | Playfair Display (3D number) |
| Assets | AI-generated (Gemini) |

## Project Structure

```
app/
  page.tsx          # Everything — scene, shaders, components, countdown
  globals.css       # Reveal animations, countdown styles
  layout.tsx        # Metadata + root layout
public/
  bg1_ai.png        # Starfield background
  clouds_back_ai.png    # Back cloud layer (wispy)
  clouds_mid_ai.png     # Mid cloud layer (swirling)
  clouds_front_ai.png   # Front cloud layer (volumetric)
  fonts/
    PlayfairDisplay-Bold.ttf
scripts/
  generate-clouds.mjs   # Procedural cloud generator (backup)
```

## License

MIT
