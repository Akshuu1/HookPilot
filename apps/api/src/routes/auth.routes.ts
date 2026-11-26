import { Router } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { oauthController } from '../controllers/oauth.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { apiKeyAuth } from '../middlewares/api-key-auth.middleware.js';
import { authRateLimiter } from '../middlewares/rate-limiter.js';
import { requireAllowedOrigin } from '../config/cors.js';

export const authRouter = Router();

authRouter.post('/register', authRateLimiter, authController.register);
authRouter.post('/login', authRateLimiter, authController.login);
authRouter.post('/refresh', requireAllowedOrigin, authController.refresh);
authRouter.post('/logout', requireAllowedOrigin, authController.logout);
authRouter.get('/me', authMiddleware, authController.getMe);
authRouter.get('/providers', oauthController.getProviders);

// Phase 19: OAuth 2.0 & OIDC routes (rate-limited)
authRouter.get('/oauth/:provider/start', authRateLimiter, oauthController.start);
authRouter.post(
  '/oauth/:provider/link-start',
  authMiddleware,
  authRateLimiter,
  oauthController.linkStart,
);
authRouter.get('/oauth/:provider/callback', authRateLimiter, oauthController.callback);
authRouter.delete('/identities/:id', authMiddleware, oauthController.unlink);

authRouter.get('/verify-key', apiKeyAuth, (req, res) => {
  res.status(200).json({
    valid: true,
    workspaceId: req.workspaceId,
    apiKeyId: req.apiKey?.id,
    name: req.apiKey?.name,
  });
});
