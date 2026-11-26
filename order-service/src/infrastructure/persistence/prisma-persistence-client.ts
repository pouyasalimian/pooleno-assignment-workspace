import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';

/** Root or interactive-transaction Prisma client, confined to infrastructure. */
export type PrismaPersistenceClient = PrismaService | Prisma.TransactionClient;
