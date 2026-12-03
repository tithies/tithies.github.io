/**
 * Extension-storage items that belong to one account (forgetting the account removes them).
 * Pure: safe to import from the background worker.
 */
export const ACCOUNT_STORAGE_PREFIXES = {
  /** Comparator: its options. */
  collectionComparison: 'local:collectionComparison:',
  /** Selling runs: the "Cards in decks" filter's options. */
  sellingDeckFilter: 'local:sellingDeckFilter:',
  /** Exports to a deck folder: the levels it splits by and the decks' name format. */
  exportFolder: 'local:exportFolder:',
  /** The Mismatches options, from before the Comparator (moved by migrateStorage); still removed by Forget in case one is left. */
  legacyDeckMismatchConfig: 'local:deckMismatchConfig:',
} as const;

export const accountStorageKeys = (accountKey: string): `local:${string}`[] =>
  Object.values(ACCOUNT_STORAGE_PREFIXES).map((prefix) => `${prefix}${accountKey}` as `local:${string}`);
