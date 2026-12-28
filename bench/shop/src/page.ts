export function paginate<T>(list: T[], page: number, size: number): { rows: T[]; pages: number } {
  const start = (page - 1) * size;
  return { rows: list.slice(start, start + size), pages: Math.ceil(list.length / size) };
}
