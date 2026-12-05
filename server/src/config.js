import 'dotenv/config';
import { fileURLToPath } from 'node:url';

export const config = {
  port: Number(process.env.PORT || 4000),
  // If MONGODB_URI is set we use MongoDB, otherwise a local JSON file.
  mongoUri: process.env.MONGODB_URI || '',
  dataFile: process.env.DATA_FILE || fileURLToPath(new URL('../data/db.json', import.meta.url)),
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
  // A proposed change expires if nobody approves it within 15 minutes.
  actionTtlMs: 15 * 60 * 1000,
};
