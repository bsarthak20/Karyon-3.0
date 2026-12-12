import { defineConfig, devices } from '@playwright/test';

const port = 5002;
const runId = `${process.pid}_${Date.now()}`;
const databaseName = `karyon_e2e_${runId}`;
const mongoUri = process.env.KARYON_E2E_MONGODB_URI ||
  `mongodb://127.0.0.1:27018/${databaseName}?replicaSet=karyonqa`;
const parsedMongoUri = new URL(mongoUri);

if (!['127.0.0.1:27018', 'localhost:27018'].includes(parsedMongoUri.host) ||
    !parsedMongoUri.pathname.slice(1).startsWith('karyon_e2e_')) {
  throw new Error('E2E tests require a disposable local karyon_e2e_* database on port 27018.');
}

process.env.KARYON_E2E_MONGODB_URI = mongoUri;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 2,
  reporter: 'list',
  globalTeardown: './e2e/global-teardown.js',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://127.0.0.1:${port}`,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  },
  webServer: {
    command: 'node src/server.js',
    url: `http://127.0.0.1:${port}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      NODE_ENV: 'test',
      PORT: String(port),
      MONGODB_URI: mongoUri,
      FRONTEND_ORIGIN: `http://127.0.0.1:${port}`,
      ACCESS_TOKEN_SECRET: 'karyon-e2e-access-secret-at-least-32-characters',
      REFRESH_TOKEN_SECRET: 'karyon-e2e-refresh-secret-at-least-32-characters'
    }
  }
});
