import { z } from 'zod';

export const approveSchema = z.strictObject({
  note: z.string().trim().max(500, 'Note must be at most 500 characters').optional(),
});

export const rejectSchema = z.strictObject({
  note: z
    .string({ error: 'A rejection reason is required' })
    .trim()
    .min(5, 'Rejection reason must be at least 5 characters')
    .max(500, 'Rejection reason must be at most 500 characters'),
});
