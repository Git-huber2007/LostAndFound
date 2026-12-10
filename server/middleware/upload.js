import multer from 'multer';
import { config } from '../config.js';

/**
 * Inspects file magic bytes to verify the buffer is genuinely JPEG, PNG, or WebP.
 * Prevents spoofed Content-Type headers.
 * @param {Buffer} buf
 * @returns {'image/jpeg' | 'image/png' | 'image/webp' | null}
 */
export function detectImageMimeFromMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.maxUploadBytes,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!config.allowedImageMimes.includes(file.mimetype)) {
      const err = new Error('Invalid image format. Only JPG, PNG, and WebP images are allowed.');
      err.statusCode = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

export const uploadSingleImage = upload.single('image');

/**
 * Validates uploaded image magic bytes and compresses/resizes it (max 1024px) via sharp
 * before sending to Gemini or saving to storage.
 * @param {Express.Multer.File | undefined} file
 * @returns {Promise<{ buffer: Buffer, mimeType: string, extension: string } | null>}
 */
export async function validateAndOptimizeImage(file) {
  if (!file) return null;

  if (file.size > config.maxUploadBytes) {
    const err = new Error('Image exceeds maximum allowed size of 5 MB.');
    err.statusCode = 413;
    throw err;
  }

  const realMime = detectImageMimeFromMagicBytes(file.buffer);
  if (!realMime) {
    const err = new Error('File content is not a valid JPG, PNG, or WebP image.');
    err.statusCode = 400;
    throw err;
  }

  try {
    const { default: sharp } = await import('sharp');
    const optimized = await sharp(file.buffer)
      .rotate()
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();

    return {
      buffer: optimized,
      mimeType: 'image/jpeg',
      extension: 'jpg',
    };
  } catch {
    // Fallback to raw validated buffer if sharp binary is unavailable
    const extMap = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
    return {
      buffer: file.buffer,
      mimeType: realMime,
      extension: extMap[realMime] || 'jpg',
    };
  }
}
