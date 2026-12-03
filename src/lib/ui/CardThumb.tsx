import { HoverCard, Image } from '@mantine/core';
import type { Finish } from '@/lib/cards/types';
import { FoilSheen } from './Foil';

export interface CardThumbProps {
  alt: string;
  small: string | null | undefined;
  large?: string | null;
  fallbackSmall?: string | null;
  fallbackLarge?: string | null;
  /** The card's finish: foil and etched shine (FoilSheen), small and large. */
  finish?: Finish | null;
  /** False when the pictures already show the foil (F2F's photos): no rainbow tint, the light and the ✦ only. */
  tint?: boolean;
}

/** Small card image for table rows; hovering shows it large. */
export function CardThumb({ alt, small, large, fallbackSmall, fallbackLarge, finish, tint }: CardThumbProps) {
  if (!small) return null;
  return (
    <HoverCard openDelay={150} position="right" shadow="md" withinPortal>
      <HoverCard.Target>
        <div style={{ width: 36, lineHeight: 0 }}>
          <FoilSheen finish={finish} radius={3} tint={tint}>
            <Image src={small} w={36} h={50} radius={3} fit="cover" loading="lazy" alt={alt} fallbackSrc={fallbackSmall ?? undefined} />
          </FoilSheen>
        </div>
      </HoverCard.Target>
      <HoverCard.Dropdown p={4}>
        <FoilSheen finish={finish} radius="md" badge="lg" tint={tint}>
          <Image src={large ?? small} w={244} radius="md" alt={alt} fallbackSrc={fallbackLarge ?? undefined} />
        </FoilSheen>
      </HoverCard.Dropdown>
    </HoverCard>
  );
}
