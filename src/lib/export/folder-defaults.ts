/**
 * A deck folder export's remembered choices, one set per target account: the levels it splits by
 * (and those that make folders), the decks' name format and each level's folders'. The fine-tuning of each
 * group isn't kept (it depends on the cards).
 */
import { useCallback } from 'react';
import { z } from 'zod';
import { ACCOUNT_STORAGE_PREFIXES } from '@/lib/accounts/storage-keys';
import { useStoredOptions } from '@/lib/ui/useStoredOptions';
import { DEFAULT_GROUPING, GROUP_KEYS, MAX_NAME_FORMAT } from './grouping';
import type { GroupKey } from './types';

/** Every field falls back to its default on its own, so one bad stored value never resets the rest. */
export const exportFolderDefaultsSchema = z.object({
  /** What each level splits by, from the top (a key once at most). */
  levels: z
    .array(z.enum(GROUP_KEYS as [GroupKey, ...GroupKey[]]))
    .max(GROUP_KEYS.length)
    .refine((ls) => new Set(ls).size === ls.length)
    .default(DEFAULT_GROUPING.levels)
    .catch(DEFAULT_GROUPING.levels),
  /** Per level: its groups are folders. */
  folders: z.array(z.boolean()).max(GROUP_KEYS.length).default(DEFAULT_GROUPING.folders).catch(DEFAULT_GROUPING.folders),
  /** The decks' name format, and each level's folders'. */
  name: z.string().max(MAX_NAME_FORMAT).default(DEFAULT_GROUPING.name).catch(DEFAULT_GROUPING.name),
  folderNames: z.array(z.string().max(MAX_NAME_FORMAT)).max(GROUP_KEYS.length).default(DEFAULT_GROUPING.folderNames).catch(DEFAULT_GROUPING.folderNames),
});

export type ExportFolderDefaults = z.infer<typeof exportFolderDefaultsSchema>;

export const parseExportFolderDefaults = (raw: unknown): ExportFolderDefaults => exportFolderDefaultsSchema.parse(raw && typeof raw === 'object' ? raw : {});

/** Extension-storage key of one account's remembered deck folder choices. */
export const exportFolderKey = (accountKey: string) => `${ACCOUNT_STORAGE_PREFIXES.exportFolder}${accountKey}` as const;

/** One account's remembered choices (null while loading, or without account: never another account's); `remember` saves a change at once. */
export function useExportFolderDefaults(accountKey: string | null) {
  const key = accountKey ? exportFolderKey(accountKey) : null;
  const { state, save, loadedKey } = useStoredOptions(key, parseExportFolderDefaults);
  const remember = useCallback((patch: Partial<ExportFolderDefaults>) => save((s) => parseExportFolderDefaults({ ...s, ...patch })), [save]);
  return { defaults: key && loadedKey === key ? state : null, remember };
}
