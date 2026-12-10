import '@mantine/core/styles.css';
import 'mantine-datatable/styles.css';
import './dashboard.css';
import { Badge, createTheme, MantineProvider } from '@mantine/core';
import ReactDOM from 'react-dom/client';
import { createHashRouter, Navigate, RouterProvider } from 'react-router';
import { AccountProvider } from '@/lib/accounts/AccountProvider';
import { Layout } from './Layout';
import { RunsPage } from '@/features/f2f-buylist/ui/RunsPage';
import { RunDetailPage } from '@/features/f2f-buylist/ui/RunDetailPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { ComparisonPage } from '@/features/collection-comparison/ui/ComparisonPage';
import { ChangeLogPage } from '@/features/change-log/ChangeLogPage';

const theme = createTheme({
  primaryColor: 'blue',
  colors: {
    // Darker than Mantine's default, slightly cool. Text 0–3, borders 4, hover 5, inputs 6,
    // cards 7, menu 8, page background 9 (see dashboard.css).
    dark: ['#d3d5da', '#b6b9c0', '#8d919a', '#6c707a', '#373a42', '#2b2e35', '#22252b', '#1a1c21', '#141619', '#0c0d10'],
  },
  defaultRadius: 'md',
  fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  components: {
    // Badges must always show their full text (Mantine truncates with "…" when space is tight).
    Badge: Badge.extend({
      styles: {
        root: { overflow: 'visible', flexShrink: 0, maxWidth: 'none' },
        label: { overflow: 'visible', textOverflow: 'clip' },
      },
    }),
  },
});

const router = createHashRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <Navigate to="/f2f/runs" replace /> },
      { path: 'f2f/runs', element: <RunsPage /> },
      { path: 'f2f/runs/:runId', element: <RunDetailPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'changes', element: <ChangeLogPage /> },
      { path: 'f2f/settings', element: <Navigate to="/settings" replace /> },
      { path: 'collection/comparator', element: <ComparisonPage /> },
      // The Scanner (SCANNER_DEV.md), and its developer page (labelling, scores, other models): neither is in the menu for now.
      // Lazy, so the dashboard loads the engine only when one of them opens.
      // The Scanner's page is rendered by the Layout (it keeps running behind the other pages): its route shows nothing.
      { path: 'collection/scanner', Component: () => null },
      // The developer page only in development builds (__DEV_TOOLS__, wxt.config.ts): released ones don't carry it.
      ...(__DEV_TOOLS__ ? [{ path: 'collection/scanner/dev', lazy: async () => ({ Component: (await import('@/features/scanner/ui/ScannerPage')).ScannerPage }) }] : []),
      // Earlier addresses of the same page.
      ...['decks/comparison', 'decks/comparisons', 'decks/mismatches'].map((path) => ({ path, element: <Navigate to="/collection/comparator" replace /> })),
      { path: '*', element: <Navigate to="/f2f/runs" replace /> },
    ],
  },
]);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <MantineProvider theme={theme} defaultColorScheme="dark">
    <AccountProvider>
      <RouterProvider router={router} />
    </AccountProvider>
  </MantineProvider>,
);
