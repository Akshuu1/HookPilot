import { z } from 'zod';

const envSchema = z.object({
  WEB_URL: z.string().url().default('http://localhost:5173'),
  API_URL: z.string().url().default('http://localhost:4000'),
  TEST_USER_EMAIL: z.string().email().default('test-runner@hookpilot.dev'),
  TEST_USER_PASSWORD: z.string().min(8).default('TestPass123!'),
  TARGET: z.enum(['local', 'staging', 'production']).default('local'),
  CLEANUP: z
    .preprocess((val) => {
      if (typeof val === 'string') return val.toLowerCase() !== 'false';
      if (typeof val === 'boolean') return val;
      return true;
    }, z.boolean())
    .default(true),
  ALLOW_PROD: z
    .preprocess((val) => {
      if (typeof val === 'string') return val.toLowerCase() === 'true';
      if (typeof val === 'boolean') return val;
      return false;
    }, z.boolean())
    .default(false),
  ALLOW_PRIVATE_DESTINATIONS: z
    .preprocess((val) => {
      if (typeof val === 'string') return val.toLowerCase() === 'true';
      if (typeof val === 'boolean') return val;
      return false;
    }, z.boolean())
    .default(false),
  MOCK_RECEIVER_PORT: z
    .preprocess((val) => {
      if (typeof val === 'string') return parseInt(val, 10);
      return val;
    }, z.number().int())
    .default(9999),
  USE_HTTPBIN: z
    .preprocess((val) => {
      if (typeof val === 'string') return val.toLowerCase() === 'true';
      if (typeof val === 'boolean') return val;
      return true;
    }, z.boolean())
    .default(true),
});

export type TestConfig = z.infer<typeof envSchema> & {
  runId: string;
};

let cachedConfig: TestConfig | null = null;

export function getConfig(): TestConfig {
  if (cachedConfig) return cachedConfig;

  const parsed = envSchema.parse({
    WEB_URL: process.env.WEB_URL,
    API_URL: process.env.API_URL,
    TEST_USER_EMAIL: process.env.TEST_USER_EMAIL,
    TEST_USER_PASSWORD: process.env.TEST_USER_PASSWORD,
    TARGET: process.env.TARGET,
    CLEANUP: process.env.CLEANUP,
    ALLOW_PROD: process.env.ALLOW_PROD,
    ALLOW_PRIVATE_DESTINATIONS: process.env.ALLOW_PRIVATE_DESTINATIONS,
    MOCK_RECEIVER_PORT: process.env.MOCK_RECEIVER_PORT,
    USE_HTTPBIN: process.env.USE_HTTPBIN,
  });

  if (parsed.TARGET === 'production' && !parsed.ALLOW_PROD) {
    throw new Error(
      'SAFETY GUARD: Destructive or load tests against TARGET=production are blocked unless ALLOW_PROD=true is explicitly set.',
    );
  }

  const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  cachedConfig = {
    ...parsed,
    runId,
  };

  return cachedConfig;
}
