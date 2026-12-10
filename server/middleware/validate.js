import { z } from 'zod';
import { ITEM_CATEGORIES } from '../config.js';

export const loginSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(80),
  // zod 4 moved string formats to the top level; z.string().email() is deprecated.
  email: z.email('Please provide a valid email address').max(120),
  role: z.enum(['owner', 'finder', 'admin']),
});

export const createItemSchema = z.object({
  type: z.enum(['LOST', 'FOUND']),
  title: z.string().min(3, 'Title must be at least 3 characters').max(120),
  description: z.string().min(10, 'Description must be at least 10 characters').max(1200),
  category: z.enum(ITEM_CATEGORIES),
  location: z.string().min(2, 'Location is required').max(120),
  dateTime: z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Invalid dateTime format',
  }),
  hiddenDetails: z.string().max(800).optional().default(''),
  // reporterId is intentionally absent: identity comes from the session token, not the body.
});

// The claimant is the authenticated user; the body carries no identity.
export const claimInitSchema = z.object({}).optional().default({});

export const claimAnswersSchema = z.object({
  answers: z
    .array(z.string().min(1, 'Answer cannot be empty').max(400))
    .min(1, 'At least one answer is required')
    .max(5),
});

export const scheduleRecoverySchema = z.object({
  selectedSlot: z.string().min(3, 'Please select a handover time slot').max(120),
});

export const confirmRecoverySchema = z.object({
  pickupCode: z.string().regex(/^\d{6}$/, 'Pickup code must be a 6-digit number'),
});

export const resolveClaimSchema = z.object({
  action: z.enum(['DISMISS_FLAG', 'ALLOW_RETRY', 'CONFIRM_FRAUD']),
  note: z.string().max(400).optional().default(''),
});

export const archiveItemSchema = z.object({
  reason: z.string().max(400).optional().default(''),
});

export const createMessageSchema = z.object({
  body: z.string().min(1, 'Message cannot be empty').max(600, 'Message must be 600 characters or fewer'),
});

export const updateItemSchema = z
  .object({
    title: z.string().min(3, 'Title must be at least 3 characters').max(120).optional(),
    description: z.string().min(10, 'Description must be at least 10 characters').max(1200).optional(),
    location: z.string().min(2, 'Location is required').max(120).optional(),
    withdraw: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.withdraw === true ||
      data.title !== undefined ||
      data.description !== undefined ||
      data.location !== undefined,
    { message: 'Provide at least one field to update or set withdraw: true' }
  );

/**
 * Express middleware factory for Zod schema validation.
 * @param {import('zod').ZodType} schema
 */
export function validateBody(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.issues.map((i) => ({
          field: i.path.join('.'),
          message: i.message,
        })),
      });
    }
    req.body = parsed.data;
    next();
  };
}
