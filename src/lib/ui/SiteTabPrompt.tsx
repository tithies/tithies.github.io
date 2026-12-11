/**
 * "Tithies needs a Moxfield tab": asked on every open dashboard page when an action needs a site
 * tab and none can be used (see src/lib/sites/tab-ask.ts). The first answer counts; the question
 * goes away by itself when a logged-in tab of the site shows up meanwhile.
 */
import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { sendMessage } from '@/lib/messaging';
import { siteTabAsksItem, type SiteTabAsk } from '@/lib/sites/tab-ask';

export function SiteTabPrompt() {
  const [asks, setAsks] = useState<SiteTabAsk[]>([]);
  /** The question answered here (hidden at once, before the background takes it away). */
  const [answered, setAnswered] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void siteTabAsksItem.getValue().then((v) => alive && setAsks(v ?? []));
    const unwatch = siteTabAsksItem.watch((v) => setAsks(v ?? []));
    return () => {
      alive = false;
      unwatch();
    };
  }, []);

  const ask = asks.find((a) => a.id !== answered);
  const reply = (open: boolean) => {
    if (!ask) return;
    setAnswered(ask.id);
    void sendMessage('answerSiteTab', { id: ask.id, open }).catch(() => {});
  };
  const label = ask?.label ?? '';
  const asleep = ask?.asleep === true;

  return (
    // Above every dialog: it can come from one (an export's preview read).
    <Modal opened={!!ask} onClose={() => reply(false)} title={`Tithies needs a ${label} tab`} centered zIndex={400}>
      <Stack>
        <Text size="sm">
          Tithies reads and changes your cards on {label} through a {label} tab where you’re logged in
          {asleep ? '.' : ask?.unusable ? '.' : ', and none is open.'}
        </Text>
        {asleep ? (
          <Text size="sm">Your {label} tab is asleep: Chrome puts tabs you haven’t used for a while to sleep, to save memory.</Text>
        ) : (
          ask?.unusable && (
            <Text size="sm">
              The {label} tab you have open can’t be used: it isn’t logged in, or it was opened before Tithies was last updated (reloading it fixes that).
            </Text>
          )
        )}
        <Text size="sm">
          {asleep ? 'Wake it?' : 'Open one?'} It comes to the front for a moment while it starts, then you’re brought back here.
          {asleep ? '' : ' It stays open afterwards, so Tithies won’t ask again while it’s open.'}
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => reply(false)}>
            Not now
          </Button>
          <Button onClick={() => reply(true)}>{asleep ? `Wake the ${label} tab` : `Open ${label}`}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
