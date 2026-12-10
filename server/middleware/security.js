import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';

/**
 * Helmet security headers configured to permit Inter font and QR code data URLs.
 */
export const helmetMiddleware = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://storage.googleapis.com'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
});

/**
 * CORS middleware.
 * The app is served same-origin, so cross-origin requests are off by default.
 * `credentials` is only enabled alongside an explicit origin allowlist -- reflecting
 * an arbitrary Origin back while allowing credentials defeats the same-origin policy.
 */
const allowedOrigins = config.corsOrigin
  .split(',')
  .map((o) => o.trim())
  .filter((o) => o && o !== '*');

export const corsMiddleware = cors(
  allowedOrigins.length > 0
    ? { origin: allowedOrigins, credentials: true }
    : { origin: false, credentials: false }
);

/**
 * General API rate limiter.
 */
export const apiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test' && process.env.TEST_RATE_LIMIT !== '1',
  message: { error: 'Too many requests. Please slow down and try again shortly.' },
});

/**
 * Stricter rate limiter for ownership verification answer submissions (anti-brute-force).
 */
export const claimAnswerRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => config.nodeEnv === 'test',
  message: { error: 'Too many verification attempts from this network. Please wait before trying again.' },
});

/**
 * Stricter limiter for pickup-code confirmation (anti-brute-force on the 6-digit code).
 */
export const pickupCodeRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => config.nodeEnv === 'test',
  message: { error: 'Too many pickup-code attempts from this network. Please wait before retrying.' },
});

/**
 * Stricter limiter for sign-in attempts.
 */
export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => config.nodeEnv === 'test',
  message: { error: 'Too many sign-in attempts. Please wait before trying again.' },
});

/**
 * Stricter limiter for demo endpoints (protects Gemini quota from abuse).
 */
export const demoRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => config.nodeEnv === 'test',
  message: { error: 'Too many demo runs from this network. Please wait before trying again.' },
});

/**
 * Rate limiter for masked match messaging to prevent spam.
 */
export const messageRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => config.nodeEnv === 'test',
  message: { error: 'Too many messages sent. Please wait a moment before sending another.' },
});

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively strips dangerous HTML/script tags and blocks prototype-pollution keys.
 * @param {any} value
 * @returns {any}
 */
export function sanitizeValue(value) {
  if (typeof value === 'string') {
    return value
      .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
      .replace(/<[^>]+>/g, '')
      .trim();
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      out[k] = sanitizeValue(v);
    }
    return out;
  }
  return value;
}

/**
 * Express middleware that sanitizes req.body and req.query against XSS payloads.
 */
export function xssSanitizer(req, _res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    for (const key of Object.keys(req.query)) {
      if (typeof req.query[key] === 'string') {
        req.query[key] = sanitizeValue(req.query[key]);
      }
    }
  }
  next();
}

/**
 * Strips finder-only hiddenDetails from any item object before sending it to clients.
 * @param {object} item
 */
export function sanitizeItemForPublic(item) {
  if (!item) return null;
  const { hiddenDetails: _hidden, ...safe } = item;
  return safe;
}
