export type Coupon = { code: string; amount: number; expires: number };

export function applyCoupon(total: number, coupon: Coupon | null, now: number): number {
  if (!coupon || now > coupon.expires) return total;
  return Math.max(0, total - coupon.amount);
}
