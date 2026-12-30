import type { HistoryBucketDto, HistoryResponse, PointDto } from '@backnet/shared';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { PointChart } from './PointChart';

const HOUR = 3_600_000;
const TO = 1_700_000_000_000;

const temperature: PointDto = {
  id: 'sim.room-temp',
  deviceId: 'sim',
  name: 'Температура в кімнаті',
  kind: 'sensor',
  access: 'r',
  unit: '°C',
  precision: 1,
  trended: true,
  value: null,
};

/** Deterministic wave, so screenshots and stories do not change between runs. */
function wave(hours: number, bucketMs: number, skip?: (ts: number) => boolean): HistoryResponse {
  const from = TO - hours * HOUR;
  const buckets: HistoryBucketDto[] = [];
  for (let ts = from; ts < TO; ts += bucketMs) {
    if (skip?.(ts) === true) continue;
    const avg = 21 + 3 * Math.sin(((ts - from) / HOUR) * 0.5);
    buckets.push({ ts, avg, min: avg - 0.6, max: avg + 0.6, count: 20 });
  }
  return { pointId: temperature.id, from, to: TO, bucketMs, buckets };
}

const meta = {
  title: 'History/PointChart',
  component: PointChart,
  args: { point: temperature, data: wave(24, 3 * 60_000) },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 900 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PointChart>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Day: Story = {};

export const Week: Story = {
  args: { data: wave(7 * 24, 20 * 60_000) },
};

export const WithGap: Story = {
  name: 'With gap (device was offline)',
  args: {
    data: wave(24, 3 * 60_000, (ts) => ts > TO - 14 * HOUR && ts < TO - 8 * HOUR),
  },
};

export const SwitchState: Story = {
  args: {
    point: { ...temperature, name: 'Насос', kind: 'binary_sensor', unit: undefined },
    data: (() => {
      const base = wave(24, 10 * 60_000);
      const buckets = base.buckets.map((bucket, index) => {
        const on = Math.floor(index / 12) % 2 === 0 ? 1 : 0;
        return { ...bucket, avg: on, min: on, max: on };
      });
      return { ...base, buckets };
    })(),
  },
};
