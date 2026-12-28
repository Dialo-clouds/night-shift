import { createHmac, timingSafeEqual } from 'node:crypto';

export function isGenuine(body: string, signature: string, secret: string): boolean {
  const expected = Buffer.from(createHmac('sha512', secret).update(body).digest('hex'));
  const given = Buffer.from(signature);
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}
