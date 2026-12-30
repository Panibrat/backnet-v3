import type { HistoryResponse, PointDto } from '@backnet/shared';
import { useTheme, alpha } from '@mui/material/styles';
import {
  Chart as ChartJS,
  Filler,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
  type ChartData,
  type ChartOptions,
} from 'chart.js';
import { useMemo } from 'react';
import { Line } from 'react-chartjs-2';
import { useTranslation } from 'react-i18next';
import { toSeries } from './chart-data';

ChartJS.register(LinearScale, PointElement, LineElement, Filler, Tooltip);

const DAY = 24 * 3_600_000;

interface Props {
  point: PointDto;
  data: HistoryResponse;
}

export function PointChart({ point, data }: Props) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const binary = point.kind === 'binary_sensor' || point.kind === 'switch';
  const longRange = data.to - data.from > DAY;

  const chart = useMemo(() => {
    const series = toSeries(data.buckets, data.bucketMs);
    const line = theme.palette.primary.main;
    const band = alpha(line, 0.15);
    const datasets: ChartData<'line', typeof series.avg>['datasets'] = [
      {
        label: t('history.max'),
        data: series.max,
        borderWidth: 0,
        pointRadius: 0,
        fill: '+1',
        backgroundColor: band,
      },
      {
        label: t('history.min'),
        data: series.min,
        borderWidth: 0,
        pointRadius: 0,
        fill: false,
      },
      {
        label: t('history.avg'),
        data: series.avg,
        borderColor: line,
        backgroundColor: line,
        borderWidth: 2,
        pointRadius: 0,
        pointHitRadius: 8,
        spanGaps: false,
        stepped: binary ? 'before' : false,
      },
    ];
    return { datasets };
  }, [data, binary, t, theme.palette.primary.main]);

  const options = useMemo((): ChartOptions<'line'> => {
    const time = new Intl.DateTimeFormat(i18n.language, {
      ...(longRange ? { day: '2-digit', month: '2-digit' } : {}),
      hour: '2-digit',
      minute: '2-digit',
    });
    const full = new Intl.DateTimeFormat(i18n.language, {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const unit = point.unit === undefined ? '' : ` ${point.unit}`;
    const text = theme.palette.text.secondary;
    const grid = theme.palette.divider;
    return {
      responsive: true,
      maintainAspectRatio: false,
      parsing: false,
      animation: false,
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      scales: {
        x: {
          type: 'linear',
          min: data.from,
          max: data.to,
          ticks: { color: text, maxTicksLimit: 6, callback: (value) => time.format(Number(value)) },
          grid: { color: grid },
        },
        y: {
          ticks: {
            color: text,
            ...(binary
              ? {
                  stepSize: 1,
                  callback: (value: number | string) =>
                    Number(value) === 1
                      ? t('boolean.true')
                      : Number(value) === 0
                        ? t('boolean.false')
                        : '',
                }
              : {}),
          },
          grid: { color: grid },
          ...(binary ? { min: -0.1, max: 1.1 } : {}),
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) =>
              items[0] === undefined ? '' : full.format(items[0].parsed.x ?? undefined),
            label: (item) =>
              `${item.dataset.label ?? ''}: ${
                binary ? String(item.parsed.y) : (item.parsed.y ?? 0).toFixed(point.precision ?? 1)
              }${binary ? '' : unit}`,
          },
        },
      },
    };
  }, [data.from, data.to, binary, longRange, point.precision, point.unit, i18n.language, t, theme]);

  return (
    <div style={{ height: 320, position: 'relative' }}>
      <Line
        data={chart}
        options={options}
        role="img"
        aria-label={t('history.chartLabel', { name: point.name })}
      />
    </div>
  );
}
