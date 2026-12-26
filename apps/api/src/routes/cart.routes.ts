import { Router, type RequestHandler } from 'express';
import { AddToCartSchema, UpdateCartItemSchema } from '@twiggy/shared';
import { z } from 'zod';
import type { CartService } from '../services/cart.service.js';

const AddCartRequestSchema = AddToCartSchema.extend({
  replaceCart: z.boolean().optional(),
});

export function createCartRouter(cartService: CartService, requireAuth: RequestHandler): Router {
  const router = Router();

  router.get('/cart', requireAuth, async (req, res, next) => {
    try {
      const cart = await cartService.viewCart(req.authUser!);
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.post('/cart/items', requireAuth, async (req, res, next) => {
    try {
      const input = AddCartRequestSchema.parse(req.body);
      const cart = await cartService.addToCart(
        req.authUser!,
        input.dishId,
        input.quantity,
        input.replaceCart ?? false,
      );
      res.status(201).json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/cart/items/:dishId', requireAuth, async (req, res, next) => {
    try {
      const input = UpdateCartItemSchema.parse(req.body);
      const cart = await cartService.updateItemQuantity(
        req.authUser!,
        String(req.params.dishId),
        input.quantity,
      );
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/cart/items/:dishId', requireAuth, async (req, res, next) => {
    try {
      const cart = await cartService.removeItem(req.authUser!, String(req.params.dishId));
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/cart', requireAuth, async (req, res, next) => {
    try {
      const cart = await cartService.clearCart(req.authUser!);
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
