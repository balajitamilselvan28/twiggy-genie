import { z } from 'zod';
import { ALLOWED_DIETS } from './types.js';

export const DietSchema = z.enum(ALLOWED_DIETS);

export const SignupSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  name: z.string().trim().min(1).max(120),
  city: z.string().trim().min(1).max(80).default('Bengaluru'),
  address: z.string().trim().max(300).optional(),
  diet: DietSchema.default('veg'),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  budget: z.number().finite().min(50).max(100000).default(500),
});

export const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const UpdateProfileSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  address: z.string().trim().max(300).nullable().optional(),
  city: z.string().trim().min(1).max(80).optional(),
  lat: z.number().finite().min(-90).max(90).nullable().optional(),
  lng: z.number().finite().min(-180).max(180).nullable().optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  budget: z.number().finite().min(0).max(100000).optional(),
});

const NO_CONTROL_CHARS_REGEX = /^[^\u0000-\u001F\u007F]+$/;

export const EvalTokenSchema = z.object({
  diet: DietSchema,
  allergens: z
    .array(z.string().regex(NO_CONTROL_CHARS_REGEX, 'Invalid characters').trim().min(1).max(40))
    .max(20)
    .default([]),
  city: z.string().regex(NO_CONTROL_CHARS_REGEX, 'Invalid city characters').trim().min(1).max(80),
  budget: z.number().finite().positive().max(100000).default(500),
});

export const SearchRestaurantsQuerySchema = z.object({
  query: z.string().trim().max(120).optional(),
  city: z.string().trim().max(80).optional(),
  cuisine: z.string().trim().max(80).optional(),
  diet: DietSchema.optional(),
  maxPrice: z.coerce.number().finite().positive().max(100000).optional(),
  minRating: z.coerce.number().finite().min(0).max(5).optional(),
  maxEtaMinutes: z.coerce.number().int().positive().max(180).optional(),
  openOnly: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .optional(),
  limit: z.coerce.number().int().min(1).max(120).default(20),
});

export const MenuQuerySchema = z.object({
  query: z.string().trim().max(120).optional(),
  diet: DietSchema.optional(),
  excludeAllergens: z.string().optional(),
  maxPrice: z.coerce.number().finite().positive().max(100000).optional(),
  maxSpice: z.coerce.number().int().min(0).max(5).optional(),
  minSpice: z.coerce.number().int().min(0).max(5).optional(),
  minRating: z.coerce.number().finite().min(0).max(5).optional(),
  maxEtaMinutes: z.coerce.number().int().positive().max(180).optional(),
  safeOnly: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .optional(),
});

export const AddToCartSchema = z.object({
  dishId: z.string().trim().min(1).max(40),
  quantity: z.number().int().min(1).max(50).default(1),
});

export const UpdateCartItemSchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

export const PreviewOrderSchema = z
  .object({
    deliveryAddress: z.string().trim().min(3).max(300).optional(),
  })
  .default({});

export const PlaceOrderSchema = z.object({
  confirmationId: z.string().trim().min(8).max(128),
});

export const OrderApprovalSchema = z.object({
  step: z.enum(['standard', 'high_value']),
});

export const CancelOrderSchema = z
  .object({
    reason: z.string().trim().max(240).optional(),
  })
  .default({});

export const GenieChatSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  conversationId: z.string().trim().max(120).optional(),
});
