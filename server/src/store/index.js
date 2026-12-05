import { createJsonStore } from './jsonStore.js';
import { createMongoStore } from './mongoStore.js';

export async function openStore({ mongoUri, dataFile }) {
  if (mongoUri) return createMongoStore(mongoUri);
  return createJsonStore(dataFile);
}

export { createJsonStore };
