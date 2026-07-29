/**
 * Procedural Cloud Layer Generator v2
 * Generates 3 cloud overlay PNGs (bg2, bg3, bg4) with dark backgrounds
 * and vivid purple/violet cloud shapes for the Cloud 9 parallax experience.
 * 
 * Uses HTML Canvas via the `canvas` npm package.
 * 
 * Usage: node scripts/generate-clouds.mjs
 */

import { createCanvas } from 'canvas';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = path.join(__dirname, '..', 'public');

const WIDTH = 1408;
const HEIGHT = 768;

// --- Simplex-like noise implementation ---
class SimplexNoise {
  constructor(seed = 42) {
    this.perm = new Uint8Array(512);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    let s = seed;
    for (let i = 255; i > 0; i--) {
      s = (s * 16807 + 0) % 2147483647;
      const j = s % (i + 1);
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  noise2D(x, y) {
    const GRAD = [
      [1, 1], [-1, 1], [1, -1], [-1, -1],
      [1, 0], [-1, 0], [0, 1], [0, -1]
    ];
    const dot = (g, x, y) => g[0] * x + g[1] * y;
    const F2 = 0.5 * (Math.sqrt(3) - 1);
    const G2 = (3 - Math.sqrt(3)) / 6;

    const s = (x + y) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G2;
    const X0 = i - t, Y0 = j - t;
    const x0 = x - X0, y0 = y - Y0;

    let i1, j1;
    if (x0 > y0) { i1 = 1; j1 = 0; }
    else { i1 = 0; j1 = 1; }

    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;

    const ii = i & 255, jj = j & 255;

    let n0 = 0, n1 = 0, n2 = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 >= 0) {
      t0 *= t0;
      const gi0 = this.perm[ii + this.perm[jj]] % 8;
      n0 = t0 * t0 * dot(GRAD[gi0], x0, y0);
    }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 >= 0) {
      t1 *= t1;
      const gi1 = this.perm[ii + i1 + this.perm[jj + j1]] % 8;
      n1 = t1 * t1 * dot(GRAD[gi1], x1, y1);
    }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 >= 0) {
      t2 *= t2;
      const gi2 = this.perm[ii + 1 + this.perm[jj + 1]] % 8;
      n2 = t2 * t2 * dot(GRAD[gi2], x2, y2);
    }

    return 70 * (n0 + n1 + n2);
  }

  fbm(x, y, octaves = 6, lacunarity = 2, gain = 0.5) {
    let value = 0;
    let amplitude = 1;
    let frequency = 1;
    let maxValue = 0;
    for (let i = 0; i < octaves; i++) {
      value += amplitude * this.noise2D(x * frequency, y * frequency);
      maxValue += amplitude;
      amplitude *= gain;
      frequency *= lacunarity;
    }
    return value / maxValue;
  }

  // Ridged noise - creates more defined cloud shapes with sharp edges
  ridgedFbm(x, y, octaves = 6, lacunarity = 2, gain = 0.5) {
    let value = 0;
    let amplitude = 1;
    let frequency = 1;
    let weight = 1;
    for (let i = 0; i < octaves; i++) {
      let signal = Math.abs(this.noise2D(x * frequency, y * frequency));
      signal = 1 - signal; // Invert to create ridges
      signal *= signal;
      signal *= weight;
      weight = Math.min(1, Math.max(0, signal * 2));
      value += signal * amplitude;
      amplitude *= gain;
      frequency *= lacunarity;
    }
    return value;
  }

  // Turbulent noise - absolute value creates billowy cloud feel
  turbulence(x, y, octaves = 6, lacunarity = 2, gain = 0.5) {
    let value = 0;
    let amplitude = 1;
    let frequency = 1;
    let maxValue = 0;
    for (let i = 0; i < octaves; i++) {
      value += amplitude * Math.abs(this.noise2D(x * frequency, y * frequency));
      maxValue += amplitude;
      amplitude *= gain;
      frequency *= lacunarity;
    }
    return value / maxValue;
  }
}

/**
 * Generate a cloud layer image
 */
function generateCloudLayer(config) {
  const {
    filename,
    seed = 42,
    density = 0.5,
    scale = 0.003,
    colors,
    octaves = 6,
    distribution = 'scattered',
    noiseType = 'fbm', // 'fbm', 'ridged', 'turbulence'
    brightness = 1.0, // overall brightness multiplier
    contrast = 1.0,   // pushes values toward 0 or 1
    softEdge = 0.3,   // width of the soft edge around threshold
    glowSpots = [],
  } = config;

  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const noise = new SimplexNoise(seed);
  const noise2 = new SimplexNoise(seed + 100);
  const noise3 = new SimplexNoise(seed + 200);
  const imageData = ctx.getImageData(0, 0, WIDTH, HEIGHT);
  const data = imageData.data;

  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const nx = x * scale;
      const ny = y * scale;

      // Primary cloud noise
      let cloudValue;
      if (noiseType === 'ridged') {
        cloudValue = noise.ridgedFbm(nx, ny, octaves, 2.0, 0.5);
      } else if (noiseType === 'turbulence') {
        cloudValue = noise.turbulence(nx, ny, octaves, 2.0, 0.5);
      } else {
        cloudValue = noise.fbm(nx, ny, octaves, 2.0, 0.5);
        cloudValue = (cloudValue + 1) * 0.5; // normalize [-1,1] to [0,1]
      }

      // Secondary noise for variation (different scale)
      const variation = noise2.fbm(nx * 0.8, ny * 1.2, 4, 2.2, 0.45);
      const variationNorm = (variation + 1) * 0.5;
      
      // Blend primary and secondary
      cloudValue = cloudValue * 0.65 + variationNorm * 0.35;

      // Third noise for fine detail
      const detail = noise3.turbulence(nx * 3, ny * 3, 3, 2.5, 0.4);
      cloudValue = cloudValue * 0.85 + detail * 0.15;

      // Apply distribution mask
      let mask = 1;
      const normalizedY = y / HEIGHT;
      const normalizedX = x / WIDTH;

      if (distribution === 'scattered') {
        const edgeDist = Math.min(
          normalizedX * 3, (1 - normalizedX) * 3,
          normalizedY * 3, (1 - normalizedY) * 3
        );
        mask = Math.min(1, edgeDist);
      } else if (distribution === 'bands') {
        const band1 = Math.exp(-Math.pow((normalizedY - 0.35) / 0.3, 2));
        const band2 = Math.exp(-Math.pow((normalizedY - 0.65) / 0.25, 2));
        const band3 = Math.exp(-Math.pow((normalizedY - 0.5) / 0.4, 2));
        mask = Math.max(band1, band2, band3);
      } else if (distribution === 'bottom-heavy') {
        // Strong bottom bias
        mask = Math.pow(normalizedY, 0.4);
        // Also spread from sides
        const sideMask = 1 - Math.pow(Math.abs(normalizedX - 0.5) * 1.5, 4) * 0.4;
        mask *= sideMask;
      } else if (distribution === 'full') {
        mask = 1;
      }

      cloudValue *= mask;

      // Apply density threshold with soft edge
      const threshold = 1 - density;
      if (cloudValue < threshold - softEdge) {
        continue; // well below threshold = pure black
      }
      
      let intensity;
      if (cloudValue < threshold) {
        // Soft edge region
        intensity = ((cloudValue - (threshold - softEdge)) / softEdge) * 0.5;
      } else {
        // Above threshold
        intensity = 0.5 + ((cloudValue - threshold) / (1 - threshold)) * 0.5;
      }

      // Apply contrast
      intensity = Math.pow(intensity, 1 / contrast);
      
      // Apply brightness
      intensity *= brightness;
      intensity = Math.min(1, intensity);

      // Color interpolation
      const colorIndex = Math.min(intensity * (colors.length - 1), colors.length - 1.001);
      const ci = Math.floor(colorIndex);
      const cf = colorIndex - ci;
      const c1 = colors[ci];
      const c2 = colors[Math.min(ci + 1, colors.length - 1)];

      const r = c1[0] + (c2[0] - c1[0]) * cf;
      const g = c1[1] + (c2[1] - c1[1]) * cf;
      const b = c1[2] + (c2[2] - c1[2]) * cf;

      const idx = (y * WIDTH + x) * 4;
      data[idx] = Math.round(Math.min(255, r));
      data[idx + 1] = Math.round(Math.min(255, g));
      data[idx + 2] = Math.round(Math.min(255, b));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(imageData, 0, 0);

  // Add glow spots for volumetric depth
  for (const spot of glowSpots) {
    const { x: sx, y: sy, radius, color, opacity, blend = 'screen' } = spot;
    const gradient = ctx.createRadialGradient(
      sx * WIDTH, sy * HEIGHT, 0,
      sx * WIDTH, sy * HEIGHT, radius * Math.min(WIDTH, HEIGHT)
    );
    gradient.addColorStop(0, `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${opacity})`);
    gradient.addColorStop(0.4, `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${opacity * 0.5})`);
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalCompositeOperation = blend;
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalCompositeOperation = 'source-over';
  }

  // Save
  const outputPath = path.join(OUTPUT_DIR, filename);
  const buffer = canvas.toBuffer('image/png');
  fs.writeFileSync(outputPath, buffer);
  console.log(`✅ Generated ${filename} (${(buffer.length / 1024).toFixed(0)} KB) → ${outputPath}`);
  return outputPath;
}

// ==========================================
// Generate the three cloud overlay layers
// ==========================================

console.log('\n🌩️  Cloud Layer Generator v2 for Cloud 9\n');
console.log(`Output: ${OUTPUT_DIR}`);
console.log(`Dimensions: ${WIDTH}x${HEIGHT}\n`);

// bg2 — Back clouds: wispy atmospheric haze, furthest from camera
// Purpose: adds atmospheric depth behind mid/front layers
generateCloudLayer({
  filename: 'bg2_gen.png',
  seed: 77,
  density: 0.7,
  scale: 0.002,
  octaves: 7,
  noiseType: 'fbm',
  brightness: 1.4,
  contrast: 0.8,
  softEdge: 0.4,
  distribution: 'bands',
  colors: [
    [15, 8, 30],       // near-black base
    [45, 25, 80],      // dark purple
    [90, 55, 150],     // medium purple
    [140, 95, 200],    // bright lavender
    [170, 130, 220],   // pale lavender highlights
  ],
  glowSpots: [
    { x: 0.3, y: 0.35, radius: 0.35, color: [120, 70, 180], opacity: 0.25 },
    { x: 0.7, y: 0.55, radius: 0.3, color: [100, 55, 160], opacity: 0.2 },
    { x: 0.5, y: 0.5, radius: 0.5, color: [80, 40, 140], opacity: 0.15 },
  ]
});

// bg3 — Mid clouds: moderate density, defined cloud formations
// Purpose: primary visible cloud layer with clear shapes
generateCloudLayer({
  filename: 'bg3_gen.png',
  seed: 234,
  density: 0.6,
  scale: 0.003,
  octaves: 6,
  noiseType: 'turbulence',
  brightness: 1.5,
  contrast: 1.1,
  softEdge: 0.3,
  distribution: 'scattered',
  colors: [
    [20, 10, 40],      // deep dark purple
    [60, 35, 110],     // dark violet
    [110, 70, 170],    // medium purple
    [155, 110, 210],   // bright purple
    [185, 145, 230],   // light lavender
  ],
  glowSpots: [
    { x: 0.25, y: 0.4, radius: 0.25, color: [130, 80, 190], opacity: 0.2 },
    { x: 0.65, y: 0.35, radius: 0.3, color: [110, 65, 175], opacity: 0.18 },
    { x: 0.5, y: 0.6, radius: 0.2, color: [90, 50, 150], opacity: 0.15 },
    { x: 0.85, y: 0.5, radius: 0.2, color: [120, 75, 180], opacity: 0.12 },
  ]
});

// bg4 — Front clouds: dense, thick, closest to camera  
// Purpose: foreground framing layer, bottom-heavy for grounding effect
generateCloudLayer({
  filename: 'bg4_gen.png',
  seed: 512,
  density: 0.65,
  scale: 0.004,
  octaves: 5,
  noiseType: 'ridged',
  brightness: 1.3,
  contrast: 1.2,
  softEdge: 0.25,
  distribution: 'bottom-heavy',
  colors: [
    [12, 6, 25],       // almost black
    [40, 20, 70],      // very dark purple
    [80, 50, 130],     // dark purple
    [130, 85, 180],    // medium purple
    [165, 120, 210],   // lighter purple for highlights
  ],
  glowSpots: [
    { x: 0.2, y: 0.7, radius: 0.3, color: [100, 60, 160], opacity: 0.22 },
    { x: 0.75, y: 0.65, radius: 0.25, color: [90, 50, 145], opacity: 0.2 },
    { x: 0.45, y: 0.8, radius: 0.35, color: [110, 70, 170], opacity: 0.18 },
    { x: 0.1, y: 0.5, radius: 0.2, color: [80, 45, 130], opacity: 0.15 },
  ]
});

console.log('\n✨ All cloud layers generated!\n');
