import { Router } from 'express';
import { z } from 'zod';
import { optimizeSmartBasket } from '../../../shared/smartBasket.js';

export const basketRouter = Router();

const basketSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(120),
        name: z.string().min(1).max(160),
        quantity: z.number().positive().max(10000),
        unit: z.string().max(40).optional(),
      }),
    )
    .max(200),
  quotes: z
    .array(
      z.object({
        id: z.string().max(120).optional(),
        itemId: z.string().min(1).max(120),
        store: z.string().min(1).max(80),
        price: z.number().nonnegative().max(1_000_000),
        packQuantity: z.number().positive().max(10000).optional(),
        packUnit: z.string().max(40).optional(),
        pricingMode: z.enum(['pack', 'loose']).optional(),
        discountAmount: z.number().nonnegative().max(1_000_000).optional(),
        inStock: z.boolean().optional(),
        pinCode: z.string().max(16).optional(),
        dataSource: z.string().max(120).optional(),
        isVerifiedLive: z.boolean().optional(),
        checkedAt: z.string().max(64).optional(),
      }),
    )
    .max(1000),
  storeConfigs: z
    .array(
      z.object({
        store: z.string().min(1).max(80),
        deliveryFee: z.number().nonnegative().max(100_000),
        platformFee: z.number().nonnegative().max(100_000),
        handlingFee: z.number().nonnegative().max(100_000).optional(),
        minOrderAmount: z.number().nonnegative().max(1_000_000),
        freeDeliveryAbove: z.number().nonnegative().max(1_000_000).nullable().optional(),
        discountAmount: z.number().nonnegative().max(1_000_000).optional(),
        couponCode: z.string().max(40).nullable().optional(),
        couponMinOrder: z.number().nonnegative().max(1_000_000).nullable().optional(),
        couponPercent: z.number().nonnegative().max(100).nullable().optional(),
        couponMaxDiscount: z.number().nonnegative().max(1_000_000).nullable().optional(),
        membershipFreeDelivery: z.boolean().optional(),
        membershipNote: z.string().max(200).optional(),
      }),
    )
    .max(30)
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
