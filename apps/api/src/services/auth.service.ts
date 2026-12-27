import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  createLogger,
  normalizeAllergens,
  normalizeDiet,
  rupeesToPaise,
  type AuthUser,
  type DietType,
} from '@twiggy/shared';
import type { AppConfig } from '../config.js';
import { AppError } from '../errors.js';
import type { DataStore, StoredUser } from '../store/types.js';

const logger = createLogger('auth-service');

export interface JwtPayload {
  sub: string;
  email: string;
  isEvalUser: boolean;
  jti: string;
}

export function toAuthUserDTO(user: StoredUser): AuthUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    isEvalUser: user.isEvalUser,
    profile: {
      address: user.profile.address,
      city: user.profile.city,
      lat: user.profile.lat,
      lng: user.profile.lng,
      diet: user.profile.diet,
      allergens: user.profile.allergens,
      defaultBudgetPaise: user.profile.defaultBudgetPaise,
    },
  };
}

export class AuthService {
  constructor(
    private store: DataStore,
    private config: AppConfig,
  ) {}

  signToken(user: StoredUser): string {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      isEvalUser: user.isEvalUser,
      jti: crypto.randomUUID(),
    };
    const expiresIn = user.isEvalUser ? this.config.evalTokenExpiresIn : this.config.jwtExpiresIn;
    return jwt.sign(payload, this.config.jwtSecret, {
      expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
      issuer: 'twiggy-genie',
      audience: 'twiggy-genie-clients',
    });
  }

  verifyToken(token: string): JwtPayload {
    try {
      const decoded = jwt.verify(token, this.config.jwtSecret, {
        issuer: 'twiggy-genie',
        audience: 'twiggy-genie-clients',
      });
      if (typeof decoded !== 'object' || !decoded || typeof decoded.sub !== 'string') {
        throw new Error('Malformed token payload');
      }
      return decoded as JwtPayload;
    } catch {
      throw new AppError(401, 'INVALID_TOKEN', 'Authentication token is invalid or expired.');
    }
  }

  async signup(input: {
    email: string;
    password: string;
    name: string;
    city: string;
    address?: string;
    diet: DietType;
    allergens: string[];
    budget: number;
  }): Promise<{ token: string; user: AuthUser }> {
    const existing = await this.store.findUserByEmail(input.email);
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const user = await this.store.createUser({
      email: input.email.toLowerCase(),
      passwordHash,
      name: input.name,
      isEvalUser: false,
      profile: {
        address: input.address ?? `${input.city} Central`,
        city: input.city,
        lat: null,
        lng: null,
        diet: normalizeDiet(input.diet),
        allergens: normalizeAllergens(input.allergens),
        defaultBudgetPaise: rupeesToPaise(input.budget),
      },
    });

    return { token: this.signToken(user), user: toAuthUserDTO(user) };
  }

  async login(input: { email: string; password: string }): Promise<{ token: string; user: AuthUser }> {
    const user = await this.store.findUserByEmail(input.email);
    if (!user) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }
    const ok = await bcrypt.compare(input.password, user.passwordHash);
    if (!ok) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }
    return { token: this.signToken(user), user: toAuthUserDTO(user) };
  }

  /**
   * Required evaluation endpoint: creates a FRESH user and profile on every call,
   * returning { token: "..." } usable against BOTH Commerce API and MCP server.
   */
  async createEvalToken(input: {
    diet: DietType;
    allergens: string[];
    city: string;
    budget: number;
  }): Promise<{ token: string }> {
    const suffix = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const email = `eval_${suffix}@eval.twiggygenie.local`;
    const randomPassword = crypto.randomBytes(24).toString('base64url');
    const passwordHash = await bcrypt.hash(randomPassword, 8);

    const user = await this.store.createUser({
      email,
      passwordHash,
      name: `Eval User (${input.city})`,
      isEvalUser: true,
      profile: {
        address: `Eval Address, ${input.city}`,
        city: input.city,
        lat: null,
        lng: null,
        diet: normalizeDiet(input.diet),
        allergens: normalizeAllergens(input.allergens),
        defaultBudgetPaise: rupeesToPaise(input.budget),
      },
    });

    logger.info('Evaluation user token issued', {
      userId: user.id,
      city: user.profile.city,
      diet: user.profile.diet,
      allergenCount: user.profile.allergens.length,
    });

    return { token: this.signToken(user) };
  }

  async getMe(userId: string): Promise<AuthUser> {
    const user = await this.store.findUserById(userId);
    if (!user) {
      throw new AppError(401, 'USER_NOT_FOUND', 'Authenticated user no longer exists.');
    }
    return toAuthUserDTO(user);
  }

  async updateProfile(
    userId: string,
    input: {
      name?: string;
      address?: string | null;
      city?: string;
      lat?: number | null;
      lng?: number | null;
      diet?: DietType;
      allergens?: string[];
      budget?: number;
    },
  ): Promise<AuthUser> {
    const updated = await this.store.updateUserProfile(userId, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.address !== undefined ? { address: input.address } : {}),
      ...(input.city !== undefined ? { city: input.city } : {}),
      ...(input.lat !== undefined ? { lat: input.lat } : {}),
      ...(input.lng !== undefined ? { lng: input.lng } : {}),
      ...(input.diet !== undefined ? { diet: normalizeDiet(input.diet) } : {}),
      ...(input.allergens !== undefined ? { allergens: normalizeAllergens(input.allergens) } : {}),
      ...(input.budget !== undefined ? { defaultBudgetPaise: rupeesToPaise(input.budget) } : {}),
    });
    return toAuthUserDTO(updated);
  }
}
