import { averageRating } from './reviews.ts';
import { display } from './money.ts';

export type Product = { id: string; name: string; price: number; ratings: number[] };

export function handle(products: Product[], path: string): { status: number; body: string } {
  const id = path.match(/^\/product\/([\w-]+)$/)?.[1];
  if (!id) return { status: 404, body: 'Not found' };
  const product = products.find((p) => p.id === id);
  if (!product) return { status: 404, body: 'Product not found' };
  return { status: 200, body: `${product.name} ${display(product.price)} ${averageRating(product.ratings).toFixed(1)}/5` };
}
