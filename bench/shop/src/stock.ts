export function reserve(stock: Map<string, number>, id: string, qty: number): void {
  const have = stock.get(id) ?? 0;
  if (have < qty) throw new Error('Not enough in stock');
  stock.set(id, have - qty);
}
