/**
 * Drizzle needs one object containing every table, both for the query builder's
 * type inference and for drizzle-kit to diff the schema. Every table file is
 * re-exported here, and this file is what `drizzle.config.ts` points at.
 */
export * from './bookings';
export * from './refresh-tokens';
export * from './travel-profiles';
export * from './trips';
export * from './users';
export * from './verification-tokens';
