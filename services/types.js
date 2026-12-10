/**
 * Shared JSDoc domain types for FindIt Detective (enforced via `tsc --checkJs --noEmit`).
 *
 * @typedef {object} ItemFingerprint
 * @property {string} [category]
 * @property {string} [subcategory]
 * @property {string} [primaryColor]
 * @property {string[]} [secondaryColors]
 * @property {string} [brand]
 * @property {string} [material]
 * @property {string[]} [distinctiveMarks]
 * @property {string} [condition]
 * @property {string} [visibleText]
 * @property {string[]} [keywords]
 * @property {number} [confidence]
 * @property {string} [altText]
 * @property {string} [source]
 *
 * @typedef {object} ItemRecord
 * @property {string} [id]
 * @property {'LOST' | 'FOUND' | string} [type]
 * @property {string} [title]
 * @property {string} [description]
 * @property {string} [category]
 * @property {string} [location]
 * @property {string | Date} [dateTime]
 * @property {string | null} [imageUrl]
 * @property {string} [imageAlt]
 * @property {ItemFingerprint} [fingerprint]
 * @property {string} [hiddenDetails]
 * @property {string} [status]
 * @property {string} [reporterId]
 * @property {string} [createdAt]
 *
 * @typedef {object} MatchBreakdown
 * @property {number} attributes
 * @property {number | null} image
 * @property {number} location
 * @property {number} time
 *
 * @typedef {object} MatchRecord
 * @property {string} id
 * @property {string} lostItemId
 * @property {string} foundItemId
 * @property {number} [score]
 * @property {string} [tier]
 * @property {MatchBreakdown} [breakdown]
 * @property {string} [reasoning]
 * @property {string} [status]
 * @property {string} [createdAt]
 *
 * @typedef {object} ClaimRecord
 * @property {string} id
 * @property {string} matchId
 * @property {string} claimantId
 * @property {string} [locale]
 * @property {string[]} [questions]
 * @property {string[]} [hiddenAnswers]
 * @property {string[]} [answers]
 * @property {string} [verdict]
 * @property {number} [score]
 * @property {string} [reasoning]
 * @property {number} [attempts]
 * @property {boolean} [flagged]
 * @property {boolean} [fraudConfirmed]
 *
 * @typedef {object} RecoveryRecord
 * @property {string} matchId
 * @property {string} location
 * @property {string[]} [proposedSlots]
 * @property {string | null} [selectedSlot]
 * @property {string} [pickupCode]
 * @property {string | null} [qrDataUrl]
 * @property {string} [instructions]
 * @property {string} [status]
 * @property {number} [codeAttempts]
 * @property {string | null} [confirmedAt]
 *
 * @typedef {object} HttpError
 * @property {string} message
 * @property {number} [statusCode]
 *
 * @typedef {Record<string, any>} StorageAdapter
 */

export {};
