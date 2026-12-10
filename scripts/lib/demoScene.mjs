/**
 * Procedural "photograph" of the demo earbuds case.
 *
 * Used when Gemini image generation is unavailable (it is limit-0 on the free tier).
 * The flat catalogue SVG reads as clipart, so this does the work a camera does:
 * shaded plastic with a specular roll-off, a contact shadow, a lit surface behind it,
 * depth-of-field falloff, vignette and sensor grain.
 */
import sharp from 'sharp';

const SIZE = 640;

/** The case itself, shaded so the plastic has a light direction instead of being flat. */
function caseSvg({ w, h, light }) {
  const lx = light === 'left' ? '0%' : '100%';
  const rx = light === 'left' ? '100%' : '0%';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 240 212">
    <defs>
      <linearGradient id="body" x1="${lx}" y1="0%" x2="${rx}" y2="100%">
        <stop offset="0%" stop-color="#4a443c"/>
        <stop offset="28%" stop-color="#2a2621"/>
        <stop offset="72%" stop-color="#1b1816"/>
        <stop offset="100%" stop-color="#0e0d0c"/>
      </linearGradient>
      <linearGradient id="rim" x1="${lx}" y1="0%" x2="${rx}" y2="100%">
        <stop offset="0%" stop-color="#8d8579" stop-opacity="0.9"/>
        <stop offset="45%" stop-color="#3a352f" stop-opacity="0.5"/>
        <stop offset="100%" stop-color="#6b6459" stop-opacity="0.45"/>
      </linearGradient>
      <radialGradient id="gloss" cx="${light === 'left' ? '32%' : '70%'}" cy="18%" r="52%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.30"/>
        <stop offset="55%" stop-color="#ffffff" stop-opacity="0.06"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="led" cx="40%" cy="35%" r="70%">
        <stop offset="0%" stop-color="#9dffd2"/>
        <stop offset="45%" stop-color="#2fa36f"/>
        <stop offset="100%" stop-color="#0f5f3f"/>
      </radialGradient>
      <filter id="soft"><feGaussianBlur stdDeviation="1.1"/></filter>
      <filter id="glow"><feGaussianBlur stdDeviation="3"/></filter>
    </defs>
    <g transform="translate(20,20)">
      <rect x="0" y="0" width="200" height="172" rx="52" fill="url(#body)"/>
      <rect x="0" y="0" width="200" height="172" rx="52" fill="none" stroke="url(#rim)" stroke-width="3.5"/>
      <path d="M4 64 H196" stroke="#0a0908" stroke-width="4" opacity="0.85"/>
      <path d="M4 62.5 H196" stroke="#7d766a" stroke-width="1.4" opacity="0.55"/>
      <circle cx="100" cy="104" r="13" fill="#2fa36f" opacity="0.45" filter="url(#glow)"/>
      <circle cx="100" cy="104" r="6.5" fill="url(#led)"/>
      <g transform="translate(140,22) rotate(-6)" filter="url(#soft)">
        <path d="M14 0 L0 22 H10 L4 40 L22 16 H12 Z" fill="#c23b22"/>
        <path d="M14 0 L0 22 H10 L4 40 L22 16 H12 Z" fill="#e6553a" opacity="0.55"/>
      </g>
      <rect x="0" y="0" width="200" height="172" rx="52" fill="url(#gloss)"/>
    </g>
  </svg>`;
}

/** The surface and room behind the object: a lit plane, not a flat fill. */
function backdropSvg({ warm, bright }) {
  const top = warm ? '#d8cdb8' : '#b9bcc0';
  const mid = warm ? '#c3b49b' : '#a3a7ac';
  const low = warm ? '#8e7f68' : '#75797e';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">
    <defs>
      <linearGradient id="wall" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="${top}"/>
        <stop offset="100%" stop-color="${mid}"/>
      </linearGradient>
      <linearGradient id="desk" x1="0%" y1="0%" x2="10%" y2="100%">
        <stop offset="0%" stop-color="${mid}"/>
        <stop offset="60%" stop-color="${low}"/>
        <stop offset="100%" stop-color="${low}"/>
      </linearGradient>
      <radialGradient id="key" cx="${bright}%" cy="14%" r="78%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.42"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${SIZE}" height="${SIZE}" fill="url(#wall)"/>
    <rect y="188" width="${SIZE}" height="${SIZE - 188}" fill="url(#desk)"/>
    <rect y="186" width="${SIZE}" height="3" fill="#000" opacity="0.12"/>
    <rect width="${SIZE}" height="${SIZE}" fill="url(#key)"/>
  </svg>`;
}

/** Vignette: a phone lens falls off at the corners. */
const vignetteSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">
  <defs><radialGradient id="v" cx="50%" cy="46%" r="72%">
    <stop offset="55%" stop-color="#000" stop-opacity="0"/>
    <stop offset="100%" stop-color="#000" stop-opacity="0.38"/>
  </radialGradient></defs>
  <rect width="${SIZE}" height="${SIZE}" fill="url(#v)"/>
</svg>`;

/** Sensor grain: without it every surface reads as vector-flat. */
async function grain(amount) {
  const px = SIZE * SIZE * 3;
  const noise = Buffer.allocUnsafe(px);
  for (let i = 0; i < px; i += 3) {
    const v = 110 + Math.round((Math.random() - 0.5) * 90);
    noise[i] = v;
    noise[i + 1] = v;
    noise[i + 2] = v;
  }
  return sharp(noise, { raw: { width: SIZE, height: SIZE, channels: 3 } })
    .ensureAlpha(amount)
    .png()
    .toBuffer();
}

/**
 * Renders one shot. `angle`, `scale` and the offsets move the camera; `warm`/`light`
 * change the lighting so the two photos are plainly separate exposures.
 */
export async function shoot({ angle, scale, offsetX, offsetY, warm, light, bright, blur, grainAlpha }) {
  const w = Math.round(SIZE * scale);
  const h = Math.round((w * 212) / 240);

  // Rendered at 2x and resampled down: straight-to-size SVG rasterising leaves jagged edges.
  const flat = await sharp(Buffer.from(caseSvg({ w: w * 2, h: h * 2, light })))
    .resize(w, h)
    .png()
    .toBuffer();
  const object = await sharp(flat)
    .rotate(angle, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const meta = await sharp(object).metadata();

  // Contact shadow: the object's own silhouette, squashed, offset and blurred.
  // sharp resizes before it composites whatever the chain order, so the squash is a second pass.
  const silhouette = await sharp({
    create: { width: meta.width, height: meta.height, channels: 4, background: { r: 10, g: 8, b: 6, alpha: 0.46 } },
  })
    .composite([{ input: object, blend: 'dest-in' }])
    .png()
    .toBuffer();
  const shadow = await sharp(silhouette)
    .resize(Math.round(meta.width * 1.1), Math.round(meta.height * 0.34), { fit: 'fill' })
    .blur(22)
    .png()
    .toBuffer();
  const sMeta = await sharp(shadow).metadata();

  const left = Math.round((SIZE - meta.width) / 2 + offsetX);
  const top = Math.round((SIZE - meta.height) / 2 + offsetY);

  const background = await sharp(Buffer.from(backdropSvg({ warm, bright })))
    // The surface is not in the focal plane; only the object is sharp.
    .blur(3.2)
    .png()
    .toBuffer();

  return sharp(background)
    .composite([
      {
        input: shadow,
        left: Math.round(left - (sMeta.width - meta.width) / 2),
        // The shadow has to start under the object, not below it, or the case floats.
        top: top + Math.round(meta.height * 0.74),
      },
      { input: object, left, top },
      { input: Buffer.from(vignetteSvg) },
      { input: await grain(grainAlpha), blend: 'overlay' },
    ])
    .blur(blur)
    .sharpen({ sigma: 0.8 })
    .png({ compressionLevel: 9 })
    .toBuffer();
}
