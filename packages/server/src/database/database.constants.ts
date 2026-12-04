import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { dbSchema } from 'shared/db';

export const DRIZZLE_DB = Symbol('DRIZZLE_DB');
export const PG_POOL = Symbol('PG_POOL');

export type DrizzleDb = NodePgDatabase<typeof dbSchema>;
