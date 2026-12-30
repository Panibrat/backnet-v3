import type { PointDto } from '@backnet/shared';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router';
import { formatUnit, formatValue } from './format';
import { WriteControl, type WriteValue } from './WriteControl';

interface PointTileProps {
  point: PointDto;
  /** The user may write and the point is writable. */
  canWrite: boolean;
  busy?: boolean;
  onWrite?: (value: WriteValue) => Promise<boolean>;
}

const noWrite = (): Promise<boolean> => Promise.resolve(false);

/** Presentation of one point: no store, no API. The container is `PointCard`. */
export function PointTile({ point, canWrite, busy = false, onWrite = noWrite }: PointTileProps) {
  const { t } = useTranslation();
  const quality = point.value?.quality;
  const muted = quality !== undefined && quality !== 'good';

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

        {canWrite ? <WriteControl point={point} busy={busy} onWrite={onWrite} /> : null}
      </CardContent>
    </Card>
  );
}
