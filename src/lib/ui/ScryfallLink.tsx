import { ActionIcon, Anchor, Tooltip, type AnchorProps } from '@mantine/core';
import { IconExternalLink } from '@tabler/icons-react';
import type { MouseEvent, ReactNode } from 'react';
import { scryfallCardLink } from '@/lib/f2f/links';

export interface ScryfallPrint {
  set: string;
  cn: string;
  /** The print's own language (from Scryfall), not the one chosen for a card. */
  lang?: string;
}

/** The link's click goes no further: in a table row or a picker, it doesn't also select the row or pick the print. */
const stop = (e: MouseEvent) => e.stopPropagation();

/** `children` (e.g. "Modern Horizons 3 · MH3 #213") as a link to the print's Scryfall page, with the external-link icon. */
export function ScryfallText({ print, children, ...props }: { print: ScryfallPrint; children: ReactNode } & AnchorProps) {
  return (
    <Tooltip label="Open on Scryfall" withinPortal openDelay={300}>
      {/* As wide as its text (in a column, a click beside it isn't the link's). */}
      <Anchor href={scryfallCardLink(print.set, print.cn, print.lang)} target="_blank" rel="noreferrer" underline="hover" onClick={stop} style={{ alignSelf: 'flex-start' }} {...props}>
        {children}
        <IconExternalLink size="0.9em" style={{ marginLeft: 3, verticalAlign: '-0.1em' }} />
      </Anchor>
    </Tooltip>
  );
}

/** The external-link icon alone, linking to the print's Scryfall page. */
export function ScryfallIcon({ print, size = 'sm' }: { print: ScryfallPrint; size?: 'xs' | 'sm' }) {
  return (
    <Tooltip label="Open on Scryfall" withinPortal openDelay={300}>
      <ActionIcon component="a" href={scryfallCardLink(print.set, print.cn, print.lang)} target="_blank" rel="noreferrer" size={size} variant="subtle" color="gray" aria-label="Open on Scryfall" onClick={stop}>
        <IconExternalLink size={size === 'xs' ? 12 : 14} />
      </ActionIcon>
    </Tooltip>
  );
}
