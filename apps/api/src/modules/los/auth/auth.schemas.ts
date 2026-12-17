import { z } from 'zod';
import { requiredText } from '../applications/schemas.js';

const email = z
  .string({ error: 'Email is required' })
  .trim()
  .toLowerCase()
  .pipe(z.email('Email must be a valid email address').max(254, 'Email is too long'));

export const registerSchema = z.strictObject({
  fullName: requiredText('Full name', 100).refine((v) => v.length >= 2, 'Full name is too short'),
  email,
  password: z
    .string({ error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    // bcrypt only uses the first 72 bytes.
    .refine((v) => Buffer.byteLength(v, 'utf8') <= 72, 'Password must be at most 72 bytes')
    .refine(
      (v) => /[A-Za-z]/.test(v) && /\d/.test(v),
      'Password must contain a letter and a number',
    ),
});

export const loginSchema = z.strictObject({
  email,
  password: z.string({ error: 'Password is required' }).min(1, 'Password is required').max(200),
});
