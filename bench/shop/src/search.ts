export function searchProducts(names: string[], query: string): string[] {
  const safe = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return names.filter((name) => new RegExp(safe, 'i').test(name));
}
