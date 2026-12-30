import type { PointDto } from '@backnet/shared';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { PointTile } from './PointTile';

const NOW = 1_700_000_000_000;

function make(overrides: Partial<PointDto> & Pick<PointDto, 'id' | 'name'>): PointDto {
  return {
    deviceId: 'sim',
    kind: 'sensor',
    access: 'r',
    trended: false,
    value: null,
    ...overrides,
  };
}

const temperature = make({
  id: 'sim.room-temp',
  name: 'Температура в кімнаті',
  unit: '°C',
  precision: 1,
  zone: 'living',
  value: { pointId: 'sim.room-temp', value: 22.6, ts: NOW, quality: 'good' },
});

const meta = {
  title: 'Points/PointTile',
  component: PointTile,
  args: {
    point: temperature,
    canWrite: false,
    busy: false,
    onWrite: fn(() => Promise.resolve(true)),
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 360 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PointTile>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sensor: Story = {};

export const WithHistory: Story = {
  args: { point: { ...temperature, trended: true } },
};

export const Stale: Story = {
  args: {
    point: {
      ...temperature,
      value: { pointId: temperature.id, value: 22.6, ts: NOW, quality: 'stale' },
    },
  },
};

export const Bad: Story = {
  args: {
    point: {
      ...temperature,
      value: { pointId: temperature.id, value: 22.6, ts: NOW, quality: 'bad' },
    },
  },
};

export const Offline: Story = {
  args: {
    point: {
      ...temperature,
      value: { pointId: temperature.id, value: 22.6, ts: NOW, quality: 'offline' },
    },
  },
};

export const NoValueYet: Story = {
  args: { point: { ...temperature, value: null } },
};

export const BinarySensor: Story = {
  args: {
    point: make({
      id: 'sim.pump',
      name: 'Насос працює',
      kind: 'binary_sensor',
      value: { pointId: 'sim.pump', value: true, ts: NOW, quality: 'good' },
    }),
  },
};

export const Setpoint: Story = {
  args: {
    canWrite: true,
    point: make({
      id: 'sim.room-setpoint',
      name: 'Уставка температури',
      kind: 'number',
      access: 'rw',
      unit: '°C',
      precision: 1,
      min: 15,
      max: 26,
      value: { pointId: 'sim.room-setpoint', value: 21, ts: NOW, quality: 'good' },
    }),
  },
};

export const SetpointBusy: Story = {
  args: { ...Setpoint.args, busy: true },
};

export const SetpointReadOnlyUser: Story = {
  args: { ...Setpoint.args, canWrite: false },
};

export const Switch: Story = {
  args: {
    canWrite: true,
    point: make({
      id: 'sim.gate',
      name: 'Ворота',
      kind: 'switch',
      access: 'rw',
      value: { pointId: 'sim.gate', value: false, ts: NOW, quality: 'good' },
    }),
  },
};
