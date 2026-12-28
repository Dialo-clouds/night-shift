export type Order = { id: string; placed: Date };

export function deliveryDate(order: Order, days: number): Date {
  const due = new Date(order.placed);
  due.setUTCDate(due.getUTCDate() + days);
  return due;
}
