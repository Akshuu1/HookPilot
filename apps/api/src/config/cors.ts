import type { Request, Response, NextFunction } from 'express';
import { env } from './env.js';
import { AppError } from '../middlewares/error-handler.js';

export interface CorsCheckOptions {
  allowMissing?: boolean;
  nodeEnv?: string;
  corsOrigin?: string;
}

/**
 * Returns array of allowed origin strings from CORS_ORIGIN.
 * e.g., "https://hook-pilot-inky.vercel.app"
 */
export function getCorsOrigins(corsOriginEnv: string = env.CORS_ORIGIN): string[] {
  return corsOriginEnv
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/**
 * Validates whether an incoming HTTP request origin is permitted by the CORS allowlist.
 *
 * - Missing Origin: allowed for non-cookie routes (e.g. mobile apps, curl, /in/:slug, server-to-server),
 *   rejected when allowMissing is false (cookie routes like /auth/refresh and /auth/logout).
 * - Production: allows ONLY exact origin matches from CORS_ORIGIN (no wildcards, no automatic
 *   *.vercel.app / *.onrender.com / localhost allowance).
 * - Non-production (development / test): allows http://localhost(:port) alongside configured CORS_ORIGIN entries.
 */
export function isOriginAllowed(
  origin: string | undefined,
  options: CorsCheckOptions = {},
): boolean {
  const allowMissing = options.allowMissing ?? true;
  if (!origin) return allowMissing;

  const nodeEnv = options.nodeEnv ?? env.NODE_ENV;
  const isProd = nodeEnv === 'production';

  // Automatically allow localhost only outside production
  if (!isProd && /^http:\/\/localhost(:\d+)?$/.test(origin)) {
    return true;
  }

  const allowedOrigins = getCorsOrigins(options.corsOrigin ?? env.CORS_ORIGIN);

  return allowedOrigins.some((pattern) => {
    if (isProd) {
      // No wildcards in production: require exact origin match
      if (pattern.includes('*')) return false;
      return pattern === origin;
    }

    if (pattern === '*' || pattern === origin) return true;
    if (pattern.includes('*')) {
      const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      const regex = new RegExp(`^${escaped}$`, 'i');
      return regex.test(origin);
    }
    return false;
  });
}

/**
 * Middleware for cookie-based authentication routes (/auth/refresh, /auth/logout)
 * that strictly requires a present and allowlisted Origin header.
 */
export function requireAllowedOrigin(req: Request, _res: Response, next: NextFunction): void {
  const origin = req.get('origin');
  if (!isOriginAllowed(origin, { allowMissing: false })) {
    next(
      new AppError(
        origin
          ? `Origin '${origin}' not allowed for cookie authentication`
          : 'Origin header is required for cookie authentication routes',
        403,
        'CORS_ERROR',
      ),
    );
    return;
  }
  next();
}
