import mongoose from 'mongoose';

/**
 * Unique indexes left behind in existing databases by fields that have since been
 * removed from their schema. Mongoose never drops an index on its own, and a unique
 * index on a field nobody writes any more treats every new document as `null`, so
 * only the first one can be saved (E11000 duplicate key ... dup key: { code: null }).
 *
 * Each entry is dropped only while its field is still absent from the schema.
 */
const STALE_INDEXES: Array<{ model: string; index: string; field: string }> = [
  // Site (Operation ATR) used to have a unique `code`; ATRs are numbered by `atrNo` now.
  { model: 'Site', index: 'code_1', field: 'code' },
];

/**
 * Indexes whose definition in an existing database no longer matches the schema.
 * Mongoose will not replace an index that already exists under the same name, so
 * the outdated one is dropped and rebuilt from the schema.
 */
const OUTDATED_INDEXES: Array<{
  model: string;
  index: string;
  isCurrent: (index: Record<string, any>) => boolean;
}> = [
  // Campaign.quotationId: was plain unique, so a second campaign without a
  // quotation failed (dup key { quotationId: null }). Now unique only for real ids.
  {
    model: 'Campaign',
    index: 'quotationId_1',
    isCurrent: (i) => Boolean(i.partialFilterExpression?.quotationId),
  },
];

export async function dropStaleIndexes(): Promise<void> {
  for (const { model: name, index, isCurrent } of OUTDATED_INDEXES) {
    const model = mongoose.models[name];
    if (!model) continue;
    try {
      const existing = (await model.collection.indexes()).find((i) => i.name === index);
      if (!existing || isCurrent(existing)) continue;
      await model.collection.dropIndex(index);
      await model.createIndexes();
      console.log(`[db] rebuilt outdated index ${model.collection.collectionName}.${index}`);
    } catch (err) {
      console.warn(`[db] could not rebuild index ${index}:`, err instanceof Error ? err.message : err);
    }
  }

  for (const { model: name, index, field } of STALE_INDEXES) {
    const model = mongoose.models[name];
    if (!model || model.schema.path(field)) continue;
    try {
      const indexes = await model.collection.indexes();
      if (!indexes.some((i) => i.name === index)) continue;
      await model.collection.dropIndex(index);
      console.log(`[db] dropped stale index ${model.collection.collectionName}.${index}`);
    } catch (err) {
      // A missing collection, or a race with another instance, is not worth failing startup over.
      console.warn(`[db] could not drop stale index ${index}:`, err instanceof Error ? err.message : err);
    }
  }
}
