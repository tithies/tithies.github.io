import { Button, Group, Paper, Stack, Text } from '@mantine/core';
import { IconCamera, IconRefresh } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { longDate, timeAgo } from '@/lib/format';
import { SettingsSection } from '@/lib/ui/SettingsSection';
import { bytesNeeded, checkLatest, installedFiles, lastCheck, measurePublished, updateKind } from '../published';

const SCANNER_PATH = '/collection/scanner';
/** A manual check spins the icon at least this long, so a fast answer still shows it happened (as the menu's). */
const MIN_SPIN_MS = 600;
const mb = (b: number) => `${Math.max(1, Math.round(b / 1e6))} MB`;

/**
 * Settings → Scanner: what the Scanner downloaded (the cards it knows, its version, its size here) and a check for a
 * newer one. Newer cards alone are added by the Scanner itself; a new version is updated on the Scanner page, where
 * the scan is (one update path). The plain-words rule holds here too: details go to the console.
 */
export function ScannerSettings() {
  const navigate = useNavigate();
  // null: nothing downloaded; undefined: still reading.
  const installed = useLiveQuery(async () => (await installedFiles()) ?? null, []);
  const latest = useLiveQuery(async () => (await lastCheck()) ?? null, []);
  const [size, setSize] = useState<number | null>(null);
  const [needed, setNeeded] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState(false);

  // The daily check, as the Scanner page does it (no request when it ran less than a day ago).
  useEffect(() => {
    void checkLatest().then((l) => l.error && console.error('Scanner: the update check failed', l.error));
  }, []);
  useEffect(() => {
    if (!installed) return setSize(null);
    let alive = true;
    void measurePublished().then((b) => alive && setSize(b));
    return () => {
      alive = false;
    };
  }, [installed]);

  const kind = updateKind(installed, latest);
  // What a download would take: the new version's files not stored here, or (nothing downloaded) the whole Scanner.
  const target = kind === 'version' || installed === null ? latest?.manifest : undefined;
  useEffect(() => {
    if (!target) return setNeeded(null);
    let alive = true;
    void bytesNeeded(target).then((b) => alive && setNeeded(b));
    return () => {
      alive = false;
    };
  }, [target]);

  const checkNow = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const [l] = await Promise.all([checkLatest({ force: true }), new Promise((r) => setTimeout(r, MIN_SPIN_MS))]);
      if (l.error) console.error('Scanner: the update check failed', l.error);
      setFailed(!!l.error);
    } finally {
      setChecking(false);
    }
  };

  if (installed === undefined) return null;
  const open = (label: string) => (
    <Button size="xs" variant={kind === 'version' ? 'filled' : 'default'} leftSection={<IconCamera size={14} />} onClick={() => navigate(SCANNER_PATH)}>
      {label}
    </Button>
  );

  return (
    <SettingsSection title="Scanner" icon={IconCamera} description="Adds cards from photos of them. What it downloads stays in this browser; your photos never leave it.">
      <Paper withBorder p="md" radius="md">
        {installed === null ? (
          <Stack gap="xs" align="flex-start">
            <Text size="sm">
              Not downloaded yet. The first time it opens, the Scanner downloads what it needs{needed ? ` (about ${mb(needed)})` : ''}, once.
            </Text>
            {open('Open the Scanner')}
          </Stack>
        ) : (
          <Stack gap="xs">
            <div>
              <Text size="sm" fw={500}>
                Knows every card up to {longDate(installed.manifest.created)}
              </Text>
              <Text size="xs" c="dimmed">
                Version {installed.manifest.version.replace(/^v/, '')}
                {size ? ` · ${mb(size)} in this browser` : ''} · updated {longDate(installed.installedAt)}
              </Text>
            </div>
            <Group gap="sm">
              <Button size="xs" variant="default" leftSection={<IconRefresh size={14} className={checking ? 'ti-spin' : undefined} />} onClick={() => void checkNow()} disabled={checking}>
                Check for update
              </Button>
              <Text size="xs" c={failed ? 'orange' : kind === 'version' ? 'blue' : 'dimmed'}>
                {checking
                  ? 'Checking…'
                  : failed
                    ? "Couldn't check for a new version: check the connection and try again."
                    : kind === 'version'
                      ? `A new version of the Scanner is out${needed ? ` (about ${mb(needed)} to download)` : ''}.`
                      : kind === 'cards'
                        ? 'Newer cards are out: the Scanner adds them by itself when it opens.'
                        : latest
                          ? `Up to date · checked ${timeAgo(latest.at)}`
                          : 'Not checked yet'}
              </Text>
            </Group>
            {kind === 'version' && !checking && <div>{open('Open the Scanner to update')}</div>}
          </Stack>
        )}
      </Paper>
    </SettingsSection>
  );
}
