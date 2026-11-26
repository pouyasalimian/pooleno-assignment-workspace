import { Prisma } from '../../../generated/prisma/client.js';
import type { OutboxPublicationRepository } from '../../../application/ports/outbox-publication.repository.js';
import type { ClaimedOutboxEvent } from '../../../application/ports/outbox-publication.repository.js';
import type { JsonValue } from '../../../application/ports/outbox-event.repository.js';
import type { PrismaPersistenceClient } from '../prisma-persistence-client.js';
import { setTimeout as delay } from 'node:timers/promises';

export class PrismaOutboxPublicationRepository implements OutboxPublicationRepository {
  constructor(private readonly prisma: PrismaPersistenceClient) {}

  claimReady(input: {
    workerId: string;
    limit: number;
    maxAttempts: number;
    now: Date;
    leaseExpiresBefore: Date;
  }): Promise<ClaimedOutboxEvent[]> {
    return this.claimWithSerializationRetry(input);
  }

  private async claimWithSerializationRetry(input: {
    workerId: string;
    limit: number;
    maxAttempts: number;
    now: Date;
    leaseExpiresBefore: Date;
  }): Promise<ClaimedOutboxEvent[]> {
    const maxSerializationRetries = 5;
    for (let retry = 0; ; retry += 1) {
      try {
        return await this.prisma.$transaction(
          async (transaction) => {
            const readyWhere = this.readyWhere(input);
            const candidates = await transaction.outboxEvent.findMany({
              where: readyWhere,
              orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
              take: input.limit,
              select: { id: true },
            });
            if (candidates.length === 0) return [];

            const ids = candidates.map(({ id }) => id);
            const claimed = await transaction.outboxEvent.updateMany({
              where: { ...readyWhere, id: { in: ids } },
              data: {
                lockedAt: input.now,
                lockedBy: input.workerId,
                attempts: { increment: 1 },
              },
            });
            if (claimed.count !== ids.length) {
              throw new OutboxClaimConflictError();
            }

            const rows = await transaction.outboxEvent.findMany({
              where: {
                id: { in: ids },
                lockedBy: input.workerId,
                publishedAt: null,
              },
            });
            const rowsById = new Map(rows.map((row) => [row.id, row]));
            return ids.map((id) => {
              const row = rowsById.get(id);
              if (!row) throw new OutboxClaimConflictError();
              return {
                id: row.id,
                aggregateType: row.aggregateType,
                aggregateId: row.aggregateId,
                eventType: row.eventType,
                eventVersion: row.eventVersion,
                payload: row.payload as JsonValue,
                occurredAt: row.occurredAt,
                attempts: row.attempts,
              };
            });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error) {
        if (retry >= maxSerializationRetries || !isClaimConflict(error)) {
          throw error;
        }
        await delay(5 * (retry + 1));
      }
    }
  }

  private readyWhere(input: {
    maxAttempts: number;
    now: Date;
    leaseExpiresBefore: Date;
  }): Prisma.OutboxEventWhereInput {
    return {
      publishedAt: null,
      attempts: { lt: input.maxAttempts },
      AND: [
        {
          OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: input.now } }],
        },
        {
          OR: [
            { lockedAt: null },
            { lockedAt: { lte: input.leaseExpiresBefore } },
          ],
        },
      ],
    };
  }

  async markPublished(input: {
    eventId: string;
    workerId: string;
    publishedAt: Date;
  }): Promise<void> {
    const result = await this.prisma.outboxEvent.updateMany({
      where: {
        id: input.eventId,
        lockedBy: input.workerId,
        publishedAt: null,
      },
      data: {
        publishedAt: input.publishedAt,
        lockedAt: null,
        lockedBy: null,
        nextAttemptAt: null,
        lastError: null,
      },
    });
    if (result.count !== 1) {
      throw new Error(
        `Outbox lease lost before acknowledging ${input.eventId}`,
      );
    }
  }

  async recordFailure(input: {
    eventId: string;
    workerId: string;
    error: string;
    nextAttemptAt: Date | null;
  }): Promise<void> {
    await this.prisma.outboxEvent.updateMany({
      where: {
        id: input.eventId,
        lockedBy: input.workerId,
        publishedAt: null,
      },
      data: {
        lastError: input.error,
        nextAttemptAt: input.nextAttemptAt,
        lockedAt: null,
        lockedBy: null,
      },
    });
  }
}

class OutboxClaimConflictError extends Error {}

function isClaimConflict(error: unknown): boolean {
  return (
    error instanceof OutboxClaimConflictError ||
    (error instanceof Error && 'code' in error && error.code === 'P2034')
  );
}
