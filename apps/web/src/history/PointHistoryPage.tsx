import type { PointDto } from '@backnet/shared';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/auth-context';
import { summarize } from './chart-data';
import { PointChart } from './PointChart';
import { DEFAULT_RANGE, RANGES, type RangeId } from './ranges';
import { useHistory, usePointList } from './use-history';

function SummaryLine({
  point,
  min,
  avg,
  max,
}: {
  point: PointDto;
  min: number;
  avg: number;
  max: number;
}) {
  const { t } = useTranslation();
  const digits = point.precision ?? 1;
  const unit = point.unit === undefined ? '' : ` ${point.unit}`;
  const fmt = (value: number) => `${value.toFixed(digits)}${unit}`;
  return (
    <Typography color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
      {t('history.summary', { min: fmt(min), avg: fmt(avg), max: fmt(max) })}
    </Typography>
  );
}

function HistoryBody({ point }: { point: PointDto }) {
  const { t } = useTranslation();
  const { sessionExpired } = useAuth();
  const [range, setRange] = useState<RangeId>(DEFAULT_RANGE);
  const history = useHistory(point.id, range);

  const error = history.error;
  useEffect(() => {
    if (error instanceof ApiError && error.status === 401) sessionExpired();
  }, [error, sessionExpired]);

  const summary = history.data === undefined ? undefined : summarize(history.data.buckets);

  return (
    <Stack spacing={2}>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={range}
        aria-label={t('history.range')}
        onChange={(_event, next: RangeId | null) => {
          if (next !== null) setRange(next);
        }}
      >
        {RANGES.map((item) => (
          <ToggleButton key={item.id} value={item.id}>
            {t(`history.ranges.${item.id}`)}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>

      {history.data === undefined ? (
        history.isPending ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
            <CircularProgress aria-label={t('points.loading')} />
          </Box>
        ) : (
          <Alert
            severity="error"
            action={
              <Button
                color="inherit"
                size="small"
                onClick={() => {
                  void history.refetch();
                }}
              >
                {t('points.retry')}
              </Button>
            }
          >
            {t('history.loadFailed')}
          </Alert>
        )
      ) : summary === undefined ? (
        <Alert severity="info">{t('history.empty')}</Alert>
      ) : (
        <>
          <PointChart point={point} data={history.data} />
          <SummaryLine point={point} {...summary} />
        </>
      )}
    </Stack>
  );
}

export function PointHistoryPage() {
  const { t } = useTranslation();
  const { sessionExpired } = useAuth();
  const { id = '' } = useParams();
  const points = usePointList();

  const error = points.error;
  useEffect(() => {
    if (error instanceof ApiError && error.status === 401) sessionExpired();
  }, [error, sessionExpired]);

  const point = points.data?.find((item) => item.id === id);

  return (
    <Stack spacing={2}>
      <Box>
        <Button component={RouterLink} to="/" size="small">
          {t('history.back')}
        </Button>
      </Box>
      {points.isPending ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress aria-label={t('points.loading')} />
        </Box>
      ) : points.isError ? (
        <Alert severity="error">{t('points.loadFailed')}</Alert>
      ) : point === undefined ? (
        <Alert severity="warning">{t('history.notFound')}</Alert>
      ) : (
        <>
          <Typography variant="h5" component="h1">
            {point.name}
          </Typography>
          {point.trended ? (
            <HistoryBody point={point} />
          ) : (
            <Alert severity="info">{t('history.notTrended')}</Alert>
          )}
        </>
      )}
    </Stack>
  );
}
