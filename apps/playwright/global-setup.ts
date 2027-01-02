import { API_URL } from './src/config/env';

const HEALTH_TIMEOUT_MS = 5_000;

async function checkApiHealth(): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/health`, {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(
      `apps/api is not reachable at ${API_URL}/health (${(error as Error).message}).\n` +
        'Run the suite through `sh scripts/pre-push-e2e.sh`, which starts the API and its own database.',
    );
  }

  if (!response.ok) {
    throw new Error(
      `apps/api health check at ${API_URL}/health returned HTTP ${response.status}. ` +
        'Is the API pointed at a reachable Postgres (see docker-compose.dev.yml)?',
    );
  }
}

// Test users are registered per-worker (see src/fixtures/test.ts /
// src/api/register-user.ts), not once globally here — this just confirms
// the API is up before any worker starts registering.
export default async function globalSetup(): Promise<void> {
  await checkApiHealth();
}
