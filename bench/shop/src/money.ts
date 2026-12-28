export function toKobo(naira: number): number {
  return Math.round(naira * 100);
}

export function display(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 })}`;
}
