import { z } from 'zod';
import { ALLOWED_DIETS } from '@twiggy/shared';

export const SearchRestaurantsInputShape = {
  query: z.string().trim().max(120).optional().describe('Search keyword matching restaurant name, cuisine, or city'),
  city: z.string().trim().max(80).optional().describe('Filter by city (defaults to user profile city)'),
  cuisine: z.string().trim().max(80).optional().describe('Filter by cuisine (e.g. South Indian, Chinese, Biryani, Desserts)'),
  diet: z.enum(ALLOWED_DIETS).optional().describe('Filter restaurants offering dishes for this diet'),
  maxPrice: z.number().finite().positive().max(100000).optional().describe('Maximum dish price in INR'),
  minRating: z.number().finite().min(0).max(5).optional().describe('Minimum restaurant rating (0-5)'),
  maxEtaMinutes: z.number().int().positive().max(180).optional().describe('Maximum estimated delivery time in minutes'),
  openOnly: z.boolean().optional().describe('Only return currently open restaurants'),
  limit: z.number().int().min(1).max(50).optional().describe('Maximum number of restaurants to return'),
};

export const GetMenuInputShape = {
  restaurantId: z.string().trim().min(1).max(40).describe('Restaurant ID, e.g. R001'),
  query: z.string().trim().max(120).optional().describe('Filter dishes by name'),
  diet: z.enum(ALLOWED_DIETS).optional().describe('Filter compatible dishes for diet'),
  excludeAllergens: z.array(z.string().trim().min(1).max(40)).optional().describe('Extra allergens to exclude'),
  maxPrice: z.number().finite().positive().max(100000).optional().describe('Maximum dish price in INR'),
  maxSpice: z.number().int().min(0).max(5).optional().describe('Maximum spice level (0-5)'),
  minSpice: z.number().int().min(0).max(5).optional().describe('Minimum spice level (0-5)'),
  safeOnly: z.boolean().optional().describe('Hide dishes violating the user diet or allergens'),
};

export const AddToCartInputShape = {
  dishId: z.string().trim().min(1).max(40).describe('Dish ID to add, e.g. D0001'),
  quantity: z.number().int().min(1).max(50).default(1).describe('Quantity to add (1-50)'),
  replaceCart: z.boolean().optional().describe('Set true to replace cart items from a different restaurant'),
};

export const ViewCartInputShape = {};

export const PreviewOrderInputShape = {
  deliveryAddress: z.string().trim().min(3).max(300).optional().describe('Optional delivery address override for this preview'),
};

export const PlaceOrderInputShape = {
  confirmationId: z.string().trim().min(8).max(128).describe('Exact confirmationId returned by preview_order for the current cart'),
  highValueConfirmed: z.boolean().optional().describe('Must be true when order total exceeds INR 2,000 and user explicitly approved'),
};

export const TrackOrderInputShape = {
  orderId: z.string().trim().min(1).max(128).describe('Order ID to track'),
};

export const CancelOrderInputShape = {
  orderId: z.string().trim().min(1).max(128).describe('Order ID to cancel (only eligible while PLACED or ACCEPTED)'),
  reason: z.string().trim().max(240).optional().describe('Optional cancellation reason'),
};

export const MCP_TOOL_NAMES = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
] as const;

export type McpToolName = (typeof MCP_TOOL_NAMES)[number];
