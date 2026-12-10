/**
 * Generates the two demo photographs used by the Vision Agent demo.
 *
 * The seeded catalogue art is SVG, which Gemini's multimodal compare rejects, so the
 * photo signal was never exercised. Rotating the SVG into a PNG fixed the format but
 * still looked like clipart, so the owner's photo is generated instead. The finder's
 * photo is a reframing of it rather than a second generation: text-to-image returns a
 * different case every time, and the demo's claim is that these are one item.
 *
 * Run: node scripts/makeDemoPhotos.mjs
 */
import 'dotenv/config';
import sharp from 'sharp';
import { GoogleGenAI } from '@google/genai';
import { writeFile, mkdir } from 'node:fs/promises';
import { shoot } from './lib/demoScene.mjs';
import { generatePhoto } from './lib/photoApi.mjs';
import { reframe } from './lib/reframe.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data/photos');
// gemini-3-pro-image is free-tier limit 0; the flash image models are the ones with quota.
const MODELS = ['gemini-3.1-flash-image', 'gemini-2.5-flash-image'];

// Lead with the object and keep the scene short. Two failure modes to avoid: the word
// "smartphone" makes the generator draw a phone, and a long lighting clause makes it draw
// the light fitting instead of the case.
const SUBJECT =
  'close up photo of a small matte black wireless earbuds charging case, closed lid, ' +
  'rounded square, with a small round red sticker on the lid';

const LOST_SHOT = `${SUBJECT}, on a pale wooden desk, warm window light, shallow depth of field`;

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

/** Returns the first inline image in a generateContent response, as a Buffer. */
async function generate(parts) {
  let lastError;
  for (const model of MODELS) {
    try {
      const res = await ai.models.generateContent({ model, contents: [{ role: 'user', parts }] });
      const image = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
      if (!image) throw new Error(`no image: ${res.candidates?.[0]?.finishReason ?? 'unknown'}`);
      console.log(`  (${model})`);
      return Buffer.from(image.inlineData.data, 'base64');
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** Normalises to the 640x640 frame the UI and the matcher expect. */
async function save(buffer, name, { cropWatermark = false } = {}) {
  const { width, height } = await sharp(buffer).metadata();
  let pipeline = sharp(buffer);
  // The free generator stamps a watermark across the bottom strip; frame above it.
  if (cropWatermark) {
    pipeline = pipeline.extract({ left: 0, top: 0, width, height: Math.round(height * 0.9) });
  }
  const png = await pipeline
    .resize(640, 640, { fit: 'cover', position: 'centre' })
    .png({ compressionLevel: 9 })
    .toBuffer();
  await writeFile(path.join(OUT, name), png);
  return png;
}

await mkdir(OUT, { recursive: true });

// Camera and lighting for the offline render, used only if both generators are down.
const LOST_SHOT_FALLBACK = {
  angle: -7, scale: 0.56, offsetX: -18, offsetY: 24,
  warm: true, light: 'left', bright: 28, blur: 0.35, grainAlpha: 0.055,
};

/**
 * Gemini first (it is the project's own model and works once billing is on), then the
 * keyless generator for a real photograph, then the local render so the script still
 * produces something offline.
 */
async function shotFor({ parts, prompt, seed, fallback }) {
  try {
    return await generate(parts);
  } catch (error) {
    console.log(`  gemini unavailable (${error.status ?? error.message})`);
  }
  try {
    return await generatePhoto({ prompt, seed });
  } catch (error) {
    console.log(`  generator unavailable (${error.message}) - rendering instead`);
    return shoot(fallback);
  }
}

const lost = await shotFor({
  parts: [{ text: LOST_SHOT }],
  prompt: LOST_SHOT,
  seed: 4242,
  fallback: LOST_SHOT_FALLBACK,
});
const lostPng = await save(lost, 'demo-lost.png', { cropWatermark: true });
console.log(`demo-lost.png   ${lostPng.length} bytes`);

// Not a second generation: text-to-image returns a different case every time, and the demo
// claims these are one item shot by two people. See lib/reframe.mjs.
// Reframed from the saved frame, not the raw response: the watermark band is gone by then.
const found = await reframe(lostPng);
console.log(`demo-found.png  ${(await save(found, 'demo-found.png')).length} bytes`);
