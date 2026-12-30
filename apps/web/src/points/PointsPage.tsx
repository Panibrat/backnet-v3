import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/auth-context';
import { startRealtime } from '../realtime/socket';
import { usePointsStore } from '../store/points-store';
import { PointCard } from './PointCard';

type LoadState = 'loading' | 'ready' | 'error';

export function PointsPage() {
  const { t } = useTranslation();
  const { sessionExpired } = useAuth();
  const groups = usePointsStore((state) => state.groups);
  const [load, setLoad] = useState<LoadState>('loading');
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setLoad('loading');
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let stopRealtime: (() => void) | undefined;
    const store = usePointsStore.getState();

    api.points().then(
      (points) => {
        if (cancelled) return;
        store.setPoints(points);
        setLoad('ready');
        // The live connection starts only after the list is loaded, so the first
        // snapshot always finds the points it refers to.
        stopRealtime = startRealtime({
          onValues: (values) => {
            usePointsStore.getState().applyValues(values);
          },
          onConnection: (state) => {
            usePointsStore.getState().setConnection(state);
          },
          onUnauthorized: sessionExpired,
        });
      },
      (error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) sessionExpired();
        else setLoad('error');
      },
    );

    return () => {
      cancelled = true;
      stopRealtime?.();
      usePointsStore.getState().reset();
    };
  }, [attempt, sessionExpired]);

  if (load === 'loading') {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress aria-label={t('points.loading')} />
      </Box>
    );
  }

  if (load === 'error') {
    return (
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
    );
  }

  if (groups.length === 0) return <Alert severity="info">{t('points.empty')}</Alert>;

  return (
    <Box sx={{ display: 'grid', gap: 4 }}>
      {groups.map((group) => (
        <Box
          component="section"
          key={group.id ?? 'ungrouped'}
          aria-labelledby={`group-${group.id ?? 'other'}`}
        >
          <Typography
            variant="h5"
            component="h2"
            id={`group-${group.id ?? 'other'}`}
            sx={{ mb: 2 }}
          >
            {group.id === undefined
              ? t('points.otherGroup')
              : t(`groups.${group.id}`, { defaultValue: group.id })}
          </Typography>
          <Box
            sx={{
              display: 'grid',
              gap: 2,
              gridTemplateColumns: {
                xs: '1fr',
                sm: 'repeat(2, minmax(0, 1fr))',
                lg: 'repeat(3, minmax(0, 1fr))',
                xl: 'repeat(4, minmax(0, 1fr))',
              },
            }}
          >
            {group.pointIds.map((id) => (
              <PointCard key={id} pointId={id} />
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
