import { ActionIcon, AppShell, Box, Burger, Divider, Group, Loader, NavLink, Stack, Text, Title, Tooltip, useComputedColorScheme, useMantineColorScheme } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconArrowsDiff, IconCamera, IconCards, IconCash, IconHistory, IconListDetails, IconMoon, IconSettings, IconSun } from '@tabler/icons-react';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { useCurrentAccount } from '@/lib/accounts/AccountProvider';
import { AccountSelector } from '@/lib/ui/AccountSelector';
import { ActivityButton } from '@/lib/ui/ActivityButton';
import { InitialSyncButton, InitialSyncProvider } from '@/lib/ui/InitialSync';
import { SiteTabPrompt } from '@/lib/ui/SiteTabPrompt';
import { UpdateMenuButton, UpdateToast } from '@/lib/ui/UpdateNotice';
import { UpdateCheckButton } from '@/lib/ui/UpdateCheck';
import iconUrl from '@/assets/tithies-icon.webp';
import f2fIcon from '@/assets/sites/f2f.png';
import { MenuArt } from './MenuArt';

/** A menu entry's icon: a Tabler icon, or a picture (a site's logo, bundled). */
type NavIcon = typeof IconHistory | string;

/** Each feature contributes a section to the navbar. Its settings go in a section of the global Settings page. */
const NAV: { label: string; icon: typeof IconCash; links: { to: string; label: string; icon: NavIcon }[] }[] = [
  {
    label: 'Market',
    icon: IconCash,
    links: [{ to: '/f2f/runs', label: 'Selling to F2F', icon: f2fIcon }],
  },
  {
    label: 'Collection',
    icon: IconCards,
    links: [
      { to: '/collection/comparator', label: 'Comparator', icon: IconArrowsDiff },
      { to: '/collection/scanner', label: 'Scanner', icon: IconCamera },
    ],
  },
];

/** The Scanner's page (loaded on the first visit): kept running behind the other pages until its work is done. */
const ScanPage = lazy(() => import('@/features/scanner/ui/ScanPage').then((m) => ({ default: m.ScanPage })));
const SCANNER_PATH = '/collection/scanner';

/** A site's logo on a small white tile, so its dark lines show in the dark theme too. */
function NavLinkIcon({ icon: Icon }: { icon: NavIcon }) {
  if (typeof Icon !== 'string') return <Icon size={18} />;
  return <img src={Icon} width={18} height={18} alt="" style={{ display: 'block', background: 'white', borderRadius: 4, padding: 1 }} />;
}

export function Layout() {
  const [opened, { toggle, close }] = useDisclosure();
  const { pathname } = useLocation();
  const { setColorScheme } = useMantineColorScheme();
  const scheme = useComputedColorScheme('dark');
  const { key: accountKey, loading } = useCurrentAccount();
  // Phones: the menu covers the page, so going to a page closes it.
  useEffect(close, [pathname]);
  // The Scanner keeps scanning behind other pages (and through an account switch) until it has nothing left to do,
  // then it closes (ScanPage's onIdleAway) and frees the graphics card; its route renders nothing itself.
  const onScanner = pathname === SCANNER_PATH;
  const [keepScanner, setKeepScanner] = useState(onScanner);
  useEffect(() => {
    if (onScanner) setKeepScanner(true);
  }, [onScanner]);
  const closeScanner = useCallback(() => setKeepScanner(false), []);

  return (
    // The initial-sync prompt of new accounts, opened from the menu and from pages.
    <InitialSyncProvider>
      {/* No header: the logo, the account and the app's buttons sit at the top of the menu, so pages get the whole height. */}
      <AppShell navbar={{ width: 220, breakpoint: 'sm', collapsed: { mobile: !opened } }} padding="md">
        <AppShell.Navbar p="xs">
          <MenuArt />
          <AppShell.Section>
            <Group justify="space-between" wrap="nowrap" px={4} pt={2} pb="xs">
              <Group gap={8} wrap="nowrap">
                <img src={iconUrl} width={34} height={34} alt="" />
                <Title order={3}>Tithies</Title>
              </Group>
              <Group gap={4} wrap="nowrap">
                <Tooltip label={scheme === 'dark' ? 'Light theme' : 'Dark theme'}>
                  <ActionIcon variant="subtle" color="gray" size="lg" onClick={() => setColorScheme(scheme === 'dark' ? 'light' : 'dark')} aria-label="Toggle color scheme">
                    {scheme === 'dark' ? <IconSun size={18} /> : <IconMoon size={18} />}
                  </ActionIcon>
                </Tooltip>
                <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" aria-label="Close the menu" />
              </Group>
            </Group>
            <Stack gap={6} mb="md">
              {/* The account band spans the menu's whole width (past its padding). */}
              <Box mx="-xs">
                <AccountSelector />
              </Box>
              {/* While a newer Tithies is published: its download, and how to update. */}
              <UpdateMenuButton />
              <InitialSyncButton />
              <ActivityButton />
            </Stack>
          </AppShell.Section>
          <AppShell.Section grow>
            {/* A section is a heading (small, bold, uppercase, with its icon) over its links; a line separates sections. */}
            {NAV.map((section, i) => (
              <div key={section.label}>
                {i > 0 && <Divider my="sm" />}
                <Group gap={6} px="sm" pb={6} wrap="nowrap" c="dimmed">
                  <section.icon size={14} stroke={2.2} />
                  <Text size="xs" fw={700} tt="uppercase" style={{ letterSpacing: '0.07em' }}>
                    {section.label}
                  </Text>
                </Group>
                {section.links.map((l) => (
                  <NavLink
                    key={l.to}
                    component={Link}
                    to={l.to}
                    label={l.label}
                    leftSection={<NavLinkIcon icon={l.icon} />}
                    active={pathname === l.to || (l.to === '/f2f/runs' && pathname.startsWith('/f2f/runs/'))}
                  />
                ))}
              </div>
            ))}
          </AppShell.Section>
          <AppShell.Section>
            <NavLink
              component={Link}
              to="/changes"
              label="Change log"
              leftSection={<IconListDetails size={18} />}
              active={pathname === '/changes'}
              className="ti-nav-on-art"
            />
            <NavLink
              component={Link}
              to="/settings"
              label="Settings"
              leftSection={<IconSettings size={18} />}
              active={pathname === '/settings'}
              className="ti-nav-on-art"
            />
            <UpdateCheckButton />
          </AppShell.Section>
        </AppShell.Navbar>
        <AppShell.Main>
          {/* Phones: the menu is hidden, this opens it. */}
          <Group gap={8} wrap="nowrap" mb="sm" hiddenFrom="sm">
            <Burger opened={opened} onClick={toggle} size="sm" aria-label="Open the menu" />
            <img src={iconUrl} width={28} height={28} alt="" />
            <Title order={4}>Tithies</Title>
          </Group>
          {/* A newer Tithies: a toast floating at the top, until closed. */}
          <UpdateToast />
          {/* "Tithies needs a Moxfield tab: open one?", asked before an action opens one. */}
          <SiteTabPrompt />
          {/* Every page remounts when the account changes: no state of one account survives into another's view. */}
          {!loading && <Outlet key={accountKey ?? 'none'} />}
          {!loading && (onScanner || keepScanner) && (
            <Suspense fallback={onScanner ? <Loader size="sm" /> : null}>
              <ScanPage visible={onScanner} onIdleAway={closeScanner} />
            </Suspense>
          )}
        </AppShell.Main>
      </AppShell>
    </InitialSyncProvider>
  );
}
