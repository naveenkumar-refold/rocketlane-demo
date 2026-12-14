import { loadConfig } from '../config.js';
import { openDatabase } from './client.js';
import { resetAndSeed } from './seed/index.js';

const cfg = loadConfig();
const { db } = await openDatabase(cfg.databaseUrl, cfg.databaseAuthToken);
await resetAndSeed(db);
console.log(`Database reset and reseeded: ${cfg.databaseUrl}`);
