import type { PointDto } from '@backnet/shared';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Slider from '@mui/material/Slider';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export type WriteValue = number | boolean | string;

interface WriteControlProps {
  point: PointDto;
  busy: boolean;
  onWrite: (value: WriteValue) => Promise<boolean>;
}

const stepFor = (point: PointDto): number =>
  point.precision !== undefined && point.precision > 0 ? 1 / 10 ** point.precision : 1;

const roundTo = (value: number, step: number): number => Math.round(value / step) * step;

function NumberControl({ point, busy, onWrite }: WriteControlProps) {
  const { t } = useTranslation();
  const current = typeof point.value?.value === 'number' ? point.value.value : undefined;
  const min = point.min ?? 0;
  const max = point.max ?? 100;
  const step = stepFor(point);
  const [draft, setDraft] = useState<number | undefined>(undefined);

  const shown = draft ?? current ?? min;
  const clamp = (value: number) => Math.min(max, Math.max(min, roundTo(value, step)));
  const changed = draft !== undefined && draft !== current;

  const apply = async () => {
    if (draft === undefined) return;
    if (await onWrite(draft)) setDraft(undefined);
  };

  return (
    <Stack spacing={1} sx={{ mt: 1 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Button
          size="small"
          variant="outlined"
          aria-label={t('write.decrease')}
          disabled={busy || shown <= min}
          onClick={() => {
            setDraft(clamp(shown - step));
          }}
        >
          −
        </Button>
        <Slider
          value={shown}
          min={min}
          max={max}
          step={step}
          disabled={busy}
          valueLabelDisplay="auto"
          aria-label={point.name}
          onChange={(_event, value) => {
            setDraft(value);
          }}
        />
        <Button
          size="small"
          variant="outlined"
          aria-label={t('write.increase')}
          disabled={busy || shown >= max}
          onClick={() => {
            setDraft(clamp(shown + step));
          }}
        >
          +
        </Button>
      </Stack>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography variant="caption" color="text.secondary">
          {t('write.range', { min, max })} {point.unit ?? ''}
        </Typography>
        <Button
          size="small"
          variant="contained"
          disabled={!changed || busy}
          onClick={() => {
            void apply();
          }}
        >
          {t('write.apply')}
        </Button>
      </Box>
    </Stack>
  );
}

function SwitchControl({ point, busy, onWrite }: WriteControlProps) {
  const { t } = useTranslation();
  const on = point.value?.value === true;
  return (
    <Switch
      checked={on}
      disabled={busy}
      slotProps={{ input: { 'aria-label': `${point.name}: ${t('write.toggle')}` } }}
      onChange={(event) => {
        void onWrite(event.target.checked);
      }}
    />
  );
}

/** The right control for a writable point, or nothing if its kind has no control yet. */
export function WriteControl(props: WriteControlProps) {
  if (props.point.kind === 'number') return <NumberControl {...props} />;
  if (props.point.kind === 'switch') return <SwitchControl {...props} />;
  return null;
}
