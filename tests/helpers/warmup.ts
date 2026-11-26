import { getConfig } from '../config.js';

export async function warmupServer(timeoutSeconds = 90): Promise<void> {
  const config = getConfig();
  const healthUrl = `${config.API_URL}/health`;
  const startTime = Date.now();
  const maxTime = timeoutSeconds * 1000;

  console.log(`[Warmup] Pinging API health at ${healthUrl} (max ${timeoutSeconds}s)...`);

  let lastError: Error | null = null;
  let attempt = 0;

  while (Date.now() - startTime < maxTime) {
    attempt++;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(healthUrl, { signal: controller.signal });
      clearTimeout(timer);

      if (res.status === 200) {
        const body = (await res.json()) as { status?: string };
        if (body.status === 'ok') {
          const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
          console.log(`[Warmup] Server is ready after ${elapsed}s (${attempt} attempts).`);
          return;
        }
      }
    } catch (err: unknown) {
      lastError = err as Error;
    }

    // Wait 1.5s between retries
    await new Promise((r) => setTimeout(r, 1500));
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  throw new Error(
    `[Warmup] FATAL: API server failed to respond at ${healthUrl} within ${elapsed}s (${attempt} attempts). Last error: ${lastError?.message || 'unknown'}`,
  );
}
