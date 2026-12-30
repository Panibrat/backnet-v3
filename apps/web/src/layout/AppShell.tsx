import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet } from 'react-router';
import { useAuth } from '../auth/auth-context';
import { groupPath } from '../points/group-path';
import { useLivePoints } from '../points/use-live-points';
import { usePointsStore } from '../store/points-store';
import { ShellLayout, type NavItem } from './ShellLayout';

function SignedInShell() {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const { load, retry } = useLivePoints();
  const connection = usePointsStore((state) => state.connection);
  const groups = usePointsStore((state) => state.groups);

  const items = useMemo<NavItem[]>(
    () => [
      { id: 'all', label: t('nav.allPoints'), to: '/' },
      ...groups.map((group) => ({
        id: group.id ?? 'other',
        label:
          group.id === undefined
            ? t('points.otherGroup')
            : t(`groups.${group.id}`, { defaultValue: group.id }),
        to: groupPath(group.id),
      })),
    ],
    [groups, t],
  );

  return (
    <ShellLayout
      items={items}
      connection={connection}
      username={user?.username}
      onLogout={() => {
        void logout();
      }}
    >
      {load === 'loading' ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress aria-label={t('points.loading')} />
        </Box>
      ) : load === 'error' ? (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={retry}>
              {t('points.retry')}
            </Button>
          }
        >
          {t('points.loadFailed')}
        </Alert>
      ) : (
        <Outlet />
      )}
    </ShellLayout>
  );
}

export function AppShell() {
  const { status } = useAuth();
  if (status === 'loading') return null;
  if (status === 'anonymous') return <Navigate to="/login" replace />;
  return <SignedInShell />;
}
