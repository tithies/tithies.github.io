/**
 * Foil and etched cards shine wherever Tithies shows them (the user's wish, 2026-12-03), so they're known at a glance:
 * - a card's picture gets a rainbow sheen, a light sweeping across it (etched: two silvery lines running down it;
 *   none when the system asks for less motion) and a ✦ in its corner: FoilSheen (CardThumb passes its finish);
 * - the finish written in a list or a table: FinishText, FinishBadge (finishWord in format.ts for plain strings).
 * The look is in dashboard.css (.ti-foil…).
 */
import { Badge, getRadius, Text, type MantineRadius } from '@mantine/core';
import type { ReactNode } from 'react';
import type { Finish } from '@/lib/cards/types';
import { finishLabel, isShiny } from '@/lib/format';

/** The picture of a card in this finish: shining when foil or etched, else as it is. `badge`: the ✦'s size (a table's
 * small thumbnail, or a large picture). `radius`: the picture's, so the sheen keeps its rounded corners. `tint`: false
 * for a picture that already shows the foil (F2F's photos of foil cards): the light and the ✦ only. */
export function FoilSheen({ finish, radius, badge = 'sm', tint = true, children }: { finish: Finish | null | undefined; radius?: MantineRadius | number; badge?: 'sm' | 'lg'; tint?: boolean; children: ReactNode }) {
  if (!isShiny(finish)) return <>{children}</>;
  const label = finishLabel(finish);
  return (
    <div className="ti-foil" data-finish={finish} data-tint={tint ? undefined : 'off'} style={{ borderRadius: getRadius(radius) }}>
      {children}
      <span className="ti-foil-badge" data-size={badge} title={label} aria-label={label}>
        ✦
      </span>
    </div>
  );
}

/** The finish in a line of text: "✦ Foil" in the foil's colours, plain "Non-foil". `label`: another name for it
 * (F2F's "Surge foil"). */
export function FinishText({ finish, label }: { finish: Finish; label?: string }) {
  const text = label ?? finishLabel(finish);
  return isShiny(finish) ? <span className="ti-foil-text">✦ {text}</span> : <>{text}</>;
}

/** A table's Finish column: a shiny badge for foil and etched, a dimmed "Non-foil". `label`: another name for it. */
export function FinishBadge({ finish, label }: { finish: Finish; label?: string }) {
  if (!isShiny(finish))
    return (
      <Text size="sm" c="dimmed">
        {label ?? finishLabel(finish)}
      </Text>
    );
  return (
    <Badge variant="gradient" gradient={{ from: 'grape', to: 'cyan' }} radius="sm" tt="none" leftSection="✦">
      {label ?? finishLabel(finish)}
    </Badge>
  );
}
