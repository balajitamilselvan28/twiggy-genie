import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../errors.js';
import type { AuthService } from '../services/auth.service.js';
import type { DataStore, StoredUser } from '../store/types.js';

declare global {
  namespace Express {
    interface Request {
      authUser?: StoredUser;
      authToken?: string;
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token?.trim()) return null;
  return token.trim();
}

export function createAuthMiddleware(authService: AuthService, store: DataStore) {
  const requireAuth = async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        throw new AppError(401, 'AUTH_REQUIRED', 'Authorization: Bearer <token> header is required.');
      }
      const payload = authService.verifyToken(token);
      const user = await store.findUserById(payload.sub);
      if (!user) {
        throw new AppError(401, 'USER_NOT_FOUND', 'Authenticated user no longer exists.');
      }
      req.authUser = user;
      req.authToken = token;
      next();
    } catch (err) {
      next(err);
    }
  };

  const optionalAuth = async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = extractBearerToken(req);
      if (token) {
        const payload = authService.verifyToken(token);
        const user = await store.findUserById(payload.sub);
        if (user) {
          req.authUser = user;
          req.authToken = token;
        }
      }
      next();
    } catch {
      // Ignore invalid optional token and continue unauthenticated
      next();
    }
  };

  return { requireAuth, optionalAuth };
}
