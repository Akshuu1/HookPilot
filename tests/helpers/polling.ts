export interface PollOptions {
  timeoutMs?: number;
  intervalMs?: number;
  description?: string;
}

export async function pollUntil<T>(
  fn: () => Promise<T | null | undefined | false>,
  options: PollOptions = {},
): Promise<T> {
  const { timeoutMs = 15000, intervalMs = 300, description = 'condition' } = options;
  const startTime = Date.now();

  while (Date.now() - startTime < timeoutMs) {
    try {
      const result = await fn();
      if (result) {
        return result;
      }
    } catch {
      // Ignore intermediate poll errors
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error(`Timeout after ${timeoutMs}ms waiting for ${description}`);
}
