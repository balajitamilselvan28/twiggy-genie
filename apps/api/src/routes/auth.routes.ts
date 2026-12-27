import { Router, type RequestHandler } from 'express';
import {
  EvalTokenSchema,
  LoginSchema,
  SignupSchema,
  UpdateProfileSchema,
} from '@twiggy/shared';
import type { AuthService } from '../services/auth.service.js';
import { toAuthUserDTO } from '../services/auth.service.js';

export function createAuthRouter(
  authService: AuthService,
  requireAuth: RequestHandler,
  rateLimiters: { auth: RequestHandler; evalToken: RequestHandler },
): Router {
  const router = Router();

  router.post('/auth/signup', rateLimiters.auth, async (req, res, next) => {
    try {
      const input = SignupSchema.parse(req.body);
      const result = await authService.signup(input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/login', rateLimiters.auth, async (req, res, next) => {
    try {
      const input = LoginSchema.parse(req.body);
      const result = await authService.login(input);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  /**
   * Evaluation token endpoint (exact required contract):
   * Input: { diet, allergens, city, budget }
   * Output: { token: "..." }
   */
  router.post('/eval/token', rateLimiters.evalToken, async (req, res, next) => {
    try {
      const input = EvalTokenSchema.parse(req.body);
      const { token } = await authService.createEvalToken(input);
      res.status(201).json({ token });
    } catch (err) {
      next(err);
    }
  });

  router.get('/auth/me', requireAuth, async (req, res) => {
    res.json({ user: toAuthUserDTO(req.authUser!) });
  });

  router.get('/profile', requireAuth, async (req, res) => {
    res.json({ user: toAuthUserDTO(req.authUser!) });
  });

  router.put('/profile', requireAuth, async (req, res, next) => {
    try {
      const input = UpdateProfileSchema.parse(req.body);
      const user = await authService.updateProfile(req.authUser!.id, input);
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/profile', requireAuth, async (req, res, next) => {
    try {
      const input = UpdateProfileSchema.parse(req.body);
      const user = await authService.updateProfile(req.authUser!.id, input);
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
