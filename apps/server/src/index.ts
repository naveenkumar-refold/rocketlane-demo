import { buildApp } from './app.js';
import { DEV_API_KEY } from './db/seed/index.js';

const app = await buildApp();
await app.listen({ port: app.config.port, host: app.config.host });
app.log.info(`Rocketlane mock on http://localhost:${app.config.port}  ·  api-key: ${DEV_API_KEY}  ·  provider: ${app.provider.kind}`);
