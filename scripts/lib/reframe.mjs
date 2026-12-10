/**
 * Derives the finder's photograph from the owner's.
 *
 * Text-to-image cannot return the same physical object twice - three attempts returned
 * three different cases - and the demo's whole claim is that these are one item shot by
 * two people. So the second photo is a second framing of the first: a tighter crop from a
 * different part of the frame, rotated, cooled and re-exposed the way another phone in
 * another room would record it.
 */
import sharp from 'sharp';

/**
 * `cropScale` picks how much of the source survives; `shiftX`/`shiftY` move the crop
 * window so the composition, not just the zoom, differs.
 */
export async function reframe(source, { cropScale = 0.72, shiftX = 0.06, shiftY = 0.04, angle = 5 } = {}) {
  const { width, height } = await sharp(source).metadata();
  const side = Math.round(Math.min(width, height) * cropScale);
  const clamp = (v, max) => Math.max(0, Math.min(max - side, Math.round(v)));

  const cropped = await sharp(source)
    .extract({
      left: clamp((width - side) / 2 + width * shiftX, width),
      top: clamp((height - side) / 2 + height * shiftY, height),
      width: side,
      height: side,
    })
    .rotate(angle, { background: { r: 0, g: 0, b: 0 } })
    .toBuffer();

  // Rotating pads the corners, so trim back into the frame before resizing.
  const rot = await sharp(cropped).metadata();
  const inner = Math.round(side * 0.86);
  return sharp(cropped)
    .extract({
      left: Math.round((rot.width - inner) / 2),
      top: Math.round((rot.height - inner) / 2),
      width: inner,
      height: inner,
    })
    // A different room and a different phone: cooler, flatter, a touch noisier.
    .modulate({ brightness: 0.95, saturation: 0.88 })
    // Per channel, not tint(): tint() greyscales first and would wipe the red sticker.
    .linear([1.0, 1.02, 1.1], [-6, -4, 2])
    .blur(0.5)
    .sharpen({ sigma: 0.6 })
    .resize(640, 640, { fit: 'cover' })
    .png({ compressionLevel: 9 })
    .toBuffer();
}
