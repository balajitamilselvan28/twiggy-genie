import { describe, expect, it } from 'vitest';
import { insertSeedBatches } from '../../../../packages/database/src/seed-batches.js';

describe('dataset seed batches', () => {
  it('resumes after committed batches without duplicating already-inserted IDs', async () => {
    const records = ['D0001', 'D0002', 'D0003', 'D0004', 'D0005'].map((id) => ({ id }));
    const persistedIds = new Set<string>();
    let firstRunCalls = 0;

    await expect(
      insertSeedBatches('Dish', records, 2, async (batch) => {
        firstRunCalls++;
        if (firstRunCalls === 2) {
          throw new Error('simulated database interruption');
        }
        let inserted = 0;
        for (const record of batch) {
          if (persistedIds.has(record.id)) continue;
          persistedIds.add(record.id);
          inserted++;
        }
        return inserted;
      }, () => {}),
    ).rejects.toMatchObject({
      message: 'Dish seed batch 2/3 (D0003..D0004) failed',
      cause: new Error('simulated database interruption'),
    });

    const progress: Array<{ batchNumber: number; insertedCount: number }> = [];
    const retry = await insertSeedBatches(
      'Dish',
      records,
      2,
      async (batch) => {
        let inserted = 0;
        for (const record of batch) {
          if (persistedIds.has(record.id)) continue;
          persistedIds.add(record.id);
          inserted++;
        }
        return inserted;
      },
      ({ batchNumber, insertedCount }) => progress.push({ batchNumber, insertedCount }),
    );

    expect(retry).toEqual({ batchCount: 3, insertedCount: 3 });
    expect([...persistedIds]).toEqual(records.map(({ id }) => id));
    expect(progress).toEqual([
      { batchNumber: 1, insertedCount: 0 },
      { batchNumber: 2, insertedCount: 2 },
      { batchNumber: 3, insertedCount: 1 },
    ]);
  });

  it('rejects invalid batch sizes', async () => {
    await expect(
      insertSeedBatches('Dish', [{ id: 'D0001' }], 0, async () => 0, () => {}),
    ).rejects.toThrow('Seed batch size must be a positive integer');
  });
});
