export type Wallet = { balance: number; seen: Set<string> };

export function credit(wallet: Wallet, eventId: string, amount: number): void {
  if (wallet.seen.has(eventId)) return;
  wallet.seen.add(eventId);
  wallet.balance += amount;
}
