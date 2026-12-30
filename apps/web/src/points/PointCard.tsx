import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/auth-context';
import { usePoint } from '../store/points-store';
import { formatUnit, formatValue } from './format';
import { WriteControl, type WriteValue } from './WriteControl';
import { writeErrorMessage } from './write-errors';

interface Notice {
  severity: 'success' | 'error';
  text: string;
}

export const PointCard = memo(function PointCard({ pointId }: { pointId: string }) {
  const { t } = useTranslation();
  const { user, sessionExpired } = useAuth();
  const point = usePoint(pointId);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>(undefined);

  if (point === undefined) return null;

  const quality = point.value?.quality;
  const muted = quality !== undefined && quality !== 'good';
  const canWrite = user?.canWrite === true && point.access === 'rw';

  const write = async (value: WriteValue): Promise<boolean> => {
    setBusy(true);
    try {
      await api.write(point.id, value);
      setNotice({ severity: 'success', text: t('write.saved') });
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) sessionExpired();
      setNotice({ severity: 'error', text: writeErrorMessage(error, t) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card variant="outlined" component="article" aria-label={point.name}>
      <CardContent>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <Typography variant="subtitle1" component="h3">
            {point.name}
          </Typography>
          {muted ? (
            <Chip
              size="small"
              color={quality === 'stale' ? 'warning' : 'error'}
              label={t(`quality.${quality}`)}
            />
          ) : null}
        </Stack>
        {point.zone !== undefined ? (
          <Typography variant="caption" color="text.secondary">
            {t(`zones.${point.zone}`, { defaultValue: point.zone })}
          </Typography>
        ) : null}

        <Typography
          variant="h4"
          component="p"
          color={muted ? 'text.secondary' : 'text.primary'}
          sx={{ mt: 1, fontVariantNumeric: 'tabular-nums' }}
        >
          {formatValue(point, t)}{' '}
          <Typography component="span" variant="h6" color="text.secondary">
            {formatUnit(point)}
          </Typography>
        </Typography>

        {point.trended ? (
          <Button
            component={RouterLink}
            to={`/points/${encodeURIComponent(point.id)}/history`}
            size="small"
            sx={{ mt: 1, ml: -1 }}
            aria-label={`${t('history.open')}: ${point.name}`}
          >
            {t('history.open')}
          </Button>
        ) : null}

        {canWrite ? <WriteControl point={point} busy={busy} onWrite={write} /> : null}
      </CardContent>

      <Snackbar
        open={notice !== undefined}
        autoHideDuration={4000}
        onClose={() => {
          setNotice(undefined);
        }}
      >
        {notice === undefined ? undefined : (
          <Alert severity={notice.severity} variant="filled">
            {notice.text}
          </Alert>
        )}
      </Snackbar>
    </Card>
  );
});
