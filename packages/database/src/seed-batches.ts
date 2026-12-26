export interface SeedBatchProgress {
  batchNumber: number;
  totalBatches: number;
  firstId: string;
  lastId: string;
  requestedCount: number;
  insertedCount: number;
}

export async function insertSeedBatches<T extends { id: string }>(
  entity: string,
  records: readonly T[],
  batchSize: number,
  insertBatch: (batch: T[]) => Promise<number>,
  onBatchCommitted: (progress: SeedBatchProgress) => void,
): Promise<{ batchCount: number; insertedCount: number }> {
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new RangeError('Seed batch size must be a positive integer');
  }

  const totalBatches = Math.ceil(records.length / batchSize);
  let insertedCount = 0;

  for (let offset = 0; offset < records.length; offset += batchSize) {
    const batch = records.slice(offset, offset + batchSize);
    const batchNumber = Math.floor(offset / batchSize) + 1;
    let inserted: number;

    try {
      inserted = await insertBatch(batch);
    } catch (cause) {
      throw new Error(
        `${entity} seed batch ${batchNumber}/${totalBatches} (${batch[0].id}..${batch[batch.length - 1].id}) failed`,
        { cause },
      );
    }

    insertedCount += inserted;
    onBatchCommitted({
      batchNumber,
      totalBatches,
      firstId: batch[0].id,
      lastId: batch[batch.length - 1].id,
      requestedCount: batch.length,
      insertedCount: inserted,
    });
  }

  return { batchCount: totalBatches, insertedCount };
}
