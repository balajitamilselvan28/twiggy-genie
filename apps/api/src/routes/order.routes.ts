import { Router, type RequestHandler } from 'express';
import {
  CancelOrderSchema,
  OrderApprovalSchema,
  PlaceOrderSchema,
  PreviewOrderSchema,
} from '@twiggy/shared';
import type { OrderService } from '../services/order.service.js';

export function createOrderRouter(orderService: OrderService, requireAuth: RequestHandler): Router {
  const router = Router();

  router.post('/orders/preview', requireAuth, async (req, res, next) => {
    try {
      const input = PreviewOrderSchema.parse(req.body ?? {});
      const preview = await orderService.previewOrder(req.authUser!, input);
      res.json({ preview });
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders/confirmations/:id/approve', requireAuth, async (req, res, next) => {
    try {
      const input = OrderApprovalSchema.parse(req.body);
      const approval = await orderService.approveOrder(
        req.authUser!,
        String(req.params.id),
        input.step,
      );
      res.json({ approval });
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders', requireAuth, async (req, res, next) => {
    try {
      const input = PlaceOrderSchema.parse(req.body);
      const order = await orderService.placeOrder(req.authUser!, input);
      res.status(201).json({ order });
    } catch (err) {
      next(err);
    }
  });

  router.get('/orders', requireAuth, async (req, res, next) => {
    try {
      const orders = await orderService.listOrders(req.authUser!);
      res.json({ orders });
    } catch (err) {
      next(err);
    }
  });

  router.get('/orders/:id', requireAuth, async (req, res, next) => {
    try {
      const order = await orderService.trackOrder(req.authUser!, String(req.params.id));
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders/:id/cancel', requireAuth, async (req, res, next) => {
    try {
      const input = CancelOrderSchema.parse(req.body ?? {});
      const order = await orderService.cancelOrder(req.authUser!, String(req.params.id), input.reason);
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
