import { Anchor, Button, Group, Paper, Stack, Text } from '@mantine/core';
import { IconDownload, IconInfoCircle, IconRefresh } from '@tabler/icons-react';
import { useState } from 'react';
import { browser } from 'wxt/browser';
import { longDate, timeAgo } from '@/lib/format';
import { CHECK_EVERY_MS, compareVersions, downloadUrl, getLatestRelease, HOW_TO_UPDATE_URL, RELEASE_PAGE_URL } from '@/lib/release';
import { SettingsSection } from '@/lib/ui/SettingsSection';
import { useUpdateState } from '@/lib/ui/UpdateCheck';

/** A manual check spins the icon at least this long, so a fast answer still shows it happened (as the menu's). */
const MIN_SPIN_MS = 600;

/**
 * Settings → Tithies: the installed version, the newest published one, and the same check as the menu's "Update
 * checked … ago" (its stored result, so both agree), with the download and how to update when a newer one is out.
 */
export function VersionSection() {
  const current = browser.runtime.getManifest().version;
  const state = useUpdateState();
  const [checking, setChecking] = useState(false);
  const host = new URL(RELEASE_PAGE_URL).host;

  const checkNow = async () => {
    if (checking) return;
    setChecking(true);
    try {
      await Promise.all([getLatestRelease({ force: true }), new Promise((r) => setTimeout(r, MIN_SPIN_MS))]);
    } finally {
      setChecking(false);
    }
  };

  const latest = state?.latest;
  const newer = latest && compareVersions(latest.version, current) > 0 ? latest : null;
  const failed = state?.ok === false;
  const checkedAt = state?.checkedAt ?? 0;

  return (
    <SettingsSection
      title="Tithies"
      icon={IconInfoCircle}
      description={`The version in this browser. Tithies doesn't update by itself: it looks for a new one every ${CHECK_EVERY_MS / 3600_000} hours while a page is open.`}
    >
      <Paper withBorder p="md" radius="md">
        <Stack gap="xs">
          <div>
            <Text size="sm" fw={500}>
              Version {current}
            </Text>
            <Text size="xs" c="dimmed">
              {latest ? `Newest published: ${latest.version}${latest.publishedAt ? `, ${longDate(latest.publishedAt)}` : ''} · ` : ''}
              <Anchor href={RELEASE_PAGE_URL} target="_blank" size="xs">
                {host}
              </Anchor>
            </Text>
          </div>
          <Group gap="sm">
            <Button size="xs" variant="default" leftSection={<IconRefresh size={14} className={checking ? 'ti-spin' : undefined} />} onClick={() => void checkNow()} disabled={checking}>
              Check for update
            </Button>
            <Text size="xs" c={failed ? 'orange' : newer ? 'blue' : 'dimmed'}>
              {checking
                ? 'Checking…'
                : failed
                  ? `Couldn't reach ${host} (offline?): try again later.`
                  : newer
                    ? `Tithies ${newer.version} is available.`
                    : checkedAt
                      ? `Up to date · checked ${timeAgo(checkedAt)}`
                      : 'Not checked yet'}
            </Text>
          </Group>
          {newer && !checking && (
            <Group gap="sm">
              <Button component="a" href={downloadUrl(newer)} size="xs" leftSection={<IconDownload size={14} />}>
                Download {newer.version}
              </Button>
              <Anchor href={HOW_TO_UPDATE_URL} target="_blank" size="xs">
                How to update
              </Anchor>
            </Group>
          )}
        </Stack>
      </Paper>
    </SettingsSection>
  );
}
