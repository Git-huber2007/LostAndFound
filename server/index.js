import { config } from './config.js';
import { initStorage } from '../services/storage/index.js';
import { createApp } from './app.js';

/**
 * Bootstraps storage and starts the FindIt Detective HTTP server.
 */
async function startServer() {
  const storage = await initStorage();
  const app = createApp();

  app.listen(config.port, () => {
    console.log(
      `🕵️  FindIt Detective running at http://localhost:${config.port} (storage: ${storage.backend})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start FindIt Detective:', err);
  process.exit(1);
});
