// Which places this account shares with other dog owners. The database decides; this device only keeps
// a copy, so that a place's page can say so without a signal.

import { placeKey } from './place-details';
import type { Place } from './places';
import { currentAccount } from './walks';

export interface Share {
  key: string; // of the place
  withName: boolean; // or anonymously
}

const keyFor = (account: string) => `pawprint.shares.${account}`;

export function readShares(account: string | null): Share[] {
  if (!account) return []; // guests can't share
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(keyFor(account)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((item) => typeof item?.key === 'string') : [];
  } catch {
    return [];
  }
}

export function writeShares(account: string, shares: Share[]): void {
  localStorage.setItem(keyFor(account), JSON.stringify(shares));
}

export function shareOf(place: Place): Share | null {
  const key = placeKey(place);
  return readShares(currentAccount()).find((share) => share.key === key) ?? null;
}

/** How a place is shared, by someone with this first name. */
export const sharedAs = ({ withName }: Share, name: string): string =>
  withName ? `Shared as ${name || 'you'}` : 'Shared anonymously';

/** They are all in the database, so none are lost. */
export function forgetShares(account: string): void {
  localStorage.removeItem(keyFor(account));
}
