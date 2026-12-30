import { z } from 'zod';

export const quality = z.enum(['good', 'stale', 'bad', 'offline']);
export type Quality = z.infer<typeof quality>;

export const pointValue = z.object({
  pointId: z.string().min(1),
  value: z.union([z.number(), z.boolean(), z.string()]),
  ts: z.number().int().nonnegative(),
  quality,
});
export type PointValue = z.infer<typeof pointValue>;
