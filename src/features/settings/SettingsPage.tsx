import { Stack, Text, Title } from '@mantine/core';
import { SellingSettings } from '@/features/f2f-buylist/ui/SellingSettings';
import { ScannerSettings } from '@/features/scanner/ui/ScannerSettings';
import { AccountsSettings } from './AccountsSettings';
import { GeneralSettings } from './GeneralSettings';
import { RemoveAllSection } from './RemoveAllSection';
import { ResetSection } from './ResetSection';
import { SiteSettings } from './SiteSettings';
import { StoredDataSection } from './StoredDataSection';
import { VersionSection } from './VersionSection';

/** One Settings page for the whole extension: shared settings, then each tool's, then data, reset, and removing everything. */
export function SettingsPage() {
  return (
    <Stack maw={1100} gap="xl">
      <div>
        <Title order={2}>Settings</Title>
        <Text size="sm" c="dimmed">
          Shared settings, the version, your accounts, each tool's own settings, and everything Tithies keeps in this browser. Settings are shared by every account.
        </Text>
      </div>
      <GeneralSettings />
      <VersionSection />
      <AccountsSettings />
      <SiteSettings />
      <SellingSettings />
      <ScannerSettings />
      <StoredDataSection />
      <ResetSection />
      <RemoveAllSection />
    </Stack>
  );
}
