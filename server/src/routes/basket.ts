import { Router } from 'express';
import { z } from 'zod';
import { optimizeSmartBasket } from '../../../shared/smartBasket.js';

export const basketRouter = Router();

const basketSchema = z.object({
  items: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      quantity: z.number().positive(),
      unit: z.string().optional(),
    }),
  ),
  quotes: z.array(
    z.object({
      id: z.string().optional(),
      itemId: z.string().min(1),
      store: z.string().min(1),
      price: z.number().nonnegative(),
      packQuantity: z.number().positive().optional(),
      packUnit: z.string().optional(),
      pricingMode: z.enum(['pack', 'loose']).optional(),
      discountAmount: z.number().nonnegative().optional(),
      inStock: z.boolean().optional(),
      pinCode: z.string().optional(),
      dataSource: z.string().optional(),
      isVerifiedLive: z.boolean().optional(),
      checkedAt: z.string().optional(),
    }),
  ),
  storeConfigs: z
    .array(
      z.object({
        store: z.string().min(1),
        deliveryFee: z.number().nonnegative(),
        platformFee: z.number().nonnegative(),
        handlingFee: z.number().nonnegative().optional(),
        minOrderAmount: z.number().nonnegative(),
        freeDeliveryAbove: z.number().nonnegative().nullable().optional(),
        discountAmount: z.number().nonnegative().optional(),
        couponCode: z.string().nullable().optional(),
        couponMinOrder: z.number().nonnegative().nullable().optional(),
        couponPercent: z.number().nonnegative().max(100).nullable().optional(),
        couponMaxDiscount: z.number().nonnegative().nullable().optional(),
        membershipFreeDelivery: z.boolean().optional(),
        membershipNote: z.string().optional(),
      }),
    )
    .optional(),
  preference: z.enum(['max_savings', 'fewer_deliveries']).optional(),
  enforceMinOrder: z.boolean().optional(),
});

basketRouter.post('/optimize', (req, res) => {
  const parsed = basketSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid Smart Basket input', details: parsed.error.flatten() });
    return;
  }

  const solution = optimizeSmartBasket(parsed.data);
  res.json(solution);
});
