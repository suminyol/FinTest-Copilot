import { z } from 'zod';

export const repaymentBodySchema = z.strictObject({
  installmentNo: z
    .number({ error: 'installmentNo must be a number' })
    .int('installmentNo must be a whole number')
    .min(1, 'installmentNo must be at least 1'),
});

export const idempotencyKeySchema = z
  .string({ error: 'Idempotency-Key header is required' })
  .regex(
    /^[A-Za-z0-9_-]{8,100}$/,
    'Idempotency-Key must be 8-100 characters of letters, digits, "-" or "_"',
  );
