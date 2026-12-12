import http from 'node:http';
import app from './app.js';
import { getConfig } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';

const config = getConfig({ requireDatabase: true });
await connectDatabase(config.MONGODB_URI);
const server = http.createServer(app);

server.listen(config.PORT, () => console.log(`Karyon API listening on port ${config.PORT}.`));

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; shutting down.`);
  server.close(async error => {
    try {
      await disconnectDatabase();
      process.exit(error ? 1 : 0);
    } catch {
      console.error('Error while disconnecting from MongoDB.');
      process.exit(1);
    }
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
