import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');

/**
 * Application configuration derived from environment variables with safe defaults.
 */
export const config = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: (process.env.CORS_ORIGIN || '').trim(),
  // Signs stateless session tokens. A missing secret means tokens die with the process
  // (fine for a demo, fatal for a cluster) -- so refuse to boot without one in production.
  sessionSecret: (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex'),
  // Only these campus addresses may hold the `admin` role; the request body cannot grant it.
  adminEmails: (process.env.ADMIN_EMAILS || 'security@niat-svyasa.edu.in')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  geminiTimeoutMs: Number(process.env.GEMINI_TIMEOUT_MS) || 15000,
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  firebase: {
    projectId: (process.env.FIREBASE_PROJECT_ID || '').trim(),
    clientEmail: (process.env.FIREBASE_CLIENT_EMAIL || '').trim(),
    privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim(),
    storageBucket: (process.env.FIREBASE_STORAGE_BUCKET || '').trim(),
  },
  uploadsDir: path.join(ROOT_DIR, 'uploads'),
  dataDir: path.join(ROOT_DIR, 'data'),
  publicDir: path.join(ROOT_DIR, 'public'),
  maxUploadBytes: 5 * 1024 * 1024, // 5 MB
  allowedImageMimes: ['image/jpeg', 'image/png', 'image/webp'],
  itemExpiryDays: 30,
  maxClaimAttempts: 2,
  maxPickupCodeAttempts: 5,
};

if (config.nodeEnv === 'production') {
  if (!process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET is required in production (sessions would not survive a restart).');
  }
  if (!config.corsOrigin || config.corsOrigin === '*') {
    throw new Error('CORS_ORIGIN must list explicit origins in production (credentialed wildcard CORS is unsafe).');
  }
}

/**
 * Returns true if a Neon / PostgreSQL DATABASE_URL is configured.
 * @returns {boolean}
 */
export function isPostgresConfigured() {
  return Boolean(config.databaseUrl);
}

/**
 * Returns true if Firebase Admin credentials are configured.
 * @returns {boolean}
 */
export function isFirebaseConfigured() {
  return Boolean(
    config.firebase.projectId && config.firebase.clientEmail && config.firebase.privateKey
  );
}

/**
 * Standardized item categories across the platform.
 */
export const ITEM_CATEGORIES = [
  'phones',
  'wallets',
  'id_cards',
  'earbuds',
  'water_bottles',
  'laptop_chargers',
  'keys',
  'bags',
  'books',
  'umbrellas',
  'other',
];

/**
 * Item lifecycle states.
 */
export const ITEM_STATUS = {
  REPORTED: 'REPORTED',
  ANALYZING: 'ANALYZING',
  MATCHING: 'MATCHING',
  POTENTIAL_MATCH: 'POTENTIAL_MATCH',
  NO_MATCH_YET: 'NO_MATCH_YET',
  CLAIMED: 'CLAIMED',
  VERIFYING: 'VERIFYING',
  VERIFIED: 'VERIFIED',
  HANDOVER_SCHEDULED: 'HANDOVER_SCHEDULED',
  RECOVERED: 'RECOVERED',
  REJECTED: 'REJECTED',
  EXPIRED: 'EXPIRED',
  ARCHIVED: 'ARCHIVED',
  WITHDRAWN: 'WITHDRAWN',
};

/**
 * Open statuses eligible for automatic matching.
 */
export const OPEN_MATCHABLE_STATUSES = new Set([
  ITEM_STATUS.REPORTED,
  ITEM_STATUS.ANALYZING,
  ITEM_STATUS.MATCHING,
  ITEM_STATUS.POTENTIAL_MATCH,
  ITEM_STATUS.NO_MATCH_YET,
]);

/**
 * NIAT SVYASA campus zones and their direct adjacency map for proximity scoring.
 */
export const CAMPUS_LOCATIONS = [
  'Central Library',
  'Academic Block A',
  'Academic Block B',
  'Innovation Lab',
  'Canteen & Food Court',
  'Main Auditorium',
  'Yoga Hall',
  'Sports Complex',
  'Boys Hostel',
  'Girls Hostel',
  'Admin Block',
  'Security Desk (Main Gate)',
];

/**
 * Adjacency map of NIAT SVYASA campus locations.
 * Direct neighbors get partial location proximity score; same location gets full score.
 */
export const CAMPUS_ADJACENCY = {
  'Central Library': ['Academic Block A', 'Innovation Lab', 'Admin Block', 'Canteen & Food Court'],
  'Academic Block A': ['Central Library', 'Academic Block B', 'Innovation Lab', 'Main Auditorium'],
  'Academic Block B': ['Academic Block A', 'Innovation Lab', 'Canteen & Food Court', 'Yoga Hall'],
  'Innovation Lab': ['Central Library', 'Academic Block A', 'Academic Block B'],
  'Canteen & Food Court': ['Central Library', 'Academic Block B', 'Boys Hostel', 'Girls Hostel', 'Sports Complex'],
  'Main Auditorium': ['Academic Block A', 'Admin Block', 'Security Desk (Main Gate)', 'Yoga Hall'],
  'Yoga Hall': ['Academic Block B', 'Main Auditorium', 'Sports Complex', 'Girls Hostel'],
  'Sports Complex': ['Canteen & Food Court', 'Yoga Hall', 'Boys Hostel'],
  'Boys Hostel': ['Canteen & Food Court', 'Sports Complex', 'Security Desk (Main Gate)'],
  'Girls Hostel': ['Canteen & Food Court', 'Yoga Hall', 'Admin Block'],
  'Admin Block': ['Central Library', 'Main Auditorium', 'Security Desk (Main Gate)', 'Girls Hostel'],
  'Security Desk (Main Gate)': ['Admin Block', 'Main Auditorium', 'Boys Hostel'],
};
