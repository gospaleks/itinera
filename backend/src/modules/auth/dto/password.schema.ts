import { z } from 'zod';

/**
 * A new password, wherever one is set: registration, reset, and change.
 *
 * A 12-character minimum and no composition rules — no required symbol, no
 * required digit. Length is what resists guessing; composition rules mostly
 * produce `Password1!` and are the OWASP guidance's explicit non-recommendation.
 * The upper bound exists so an enormous input cannot turn one request into
 * seconds of argon2 work.
 *
 * Shared rather than repeated so the three routes cannot drift apart: a rule
 * that holds at registration but not at reset is a rule that does not hold.
 */
export const PasswordSchema = z.string().min(12).max(128);
