import { MongoClient } from 'mongodb';

// Same interface as jsonStore, backed by MongoDB. We keep our own string
// `id` field (instead of exposing ObjectId) so the rest of the app does not
// care which store is in use.
export async function createMongoStore(uri) {
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(); // database name comes from the URI
  const hideMongoId = { projection: { _id: 0 } };

  for (const name of ['jobs', 'candidates', 'documents', 'actions', 'audit']) {
    await db.collection(name).createIndex({ id: 1 }, { unique: true });
  }
  await db.collection('candidates').createIndex({ email: 1, jobId: 1 });

  return {
    kind: 'mongo',

    async find(name, query = {}, { sort, limit } = {}) {
      let cursor = db.collection(name).find(query, hideMongoId);
      if (sort) cursor = cursor.sort(sort);
      if (limit) cursor = cursor.limit(limit);
      return cursor.toArray();
    },

    async findOne(name, query) {
      return db.collection(name).findOne(query, hideMongoId);
    },

    async insert(name, doc) {
      const stored = { ...doc, version: 1 };
      await db.collection(name).insertOne({ ...stored });
      return stored;
    },

    async insertMany(name, docs) {
      if (docs.length === 0) return [];
      const stored = docs.map((d) => ({ ...d, version: 1 }));
      await db.collection(name).insertMany(stored.map((d) => ({ ...d })));
      return stored;
    },

    async update(name, id, patch, expectedVersion) {
      const filter = { id };
      if (expectedVersion !== undefined) filter.version = expectedVersion;
      return db.collection(name).findOneAndUpdate(
        filter,
        { $set: patch, $inc: { version: 1 } },
        { returnDocument: 'after', ...hideMongoId },
      );
    },

    async remove(name, id) {
      const res = await db.collection(name).deleteOne({ id });
      return res.deletedCount === 1;
    },

    async count(name, query = {}) {
      return db.collection(name).countDocuments(query);
    },

    async clearAll() {
      await db.dropDatabase();
    },

    async close() {
      await client.close();
    },
  };
}
