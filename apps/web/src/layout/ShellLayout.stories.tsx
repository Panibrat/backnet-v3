import Box from '@mui/material/Box';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { PointTile } from '../points/PointTile';
import { ShellLayout, type NavItem } from './ShellLayout';

const NOW = 1_700_000_000_000;

const items: NavItem[] = [
  { id: 'all', label: 'Усі точки', to: '/' },
  { id: 'climate', label: 'Клімат', to: '/groups/climate' },
  { id: 'heating', label: 'Опалення', to: '/groups/heating' },
  { id: 'gate', label: 'Ворота', to: '/groups/gate' },
];

function Content() {
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 2,
        gridTemplateColumns: {
          xs: '1fr',
          sm: 'repeat(2, minmax(0, 1fr))',
          lg: 'repeat(3, minmax(0, 1fr))',
        },
      }}
    >
      {['Вітальня', 'Кухня', 'Спальня'].map((room, index) => (
        <PointTile
          key={room}
          canWrite={false}
          point={{
            id: `sim.temp-${String(index)}`,
            deviceId: 'sim',
            name: `Температура: ${room}`,
            kind: 'sensor',
            access: 'r',
            unit: '°C',
            precision: 1,
            trended: true,
            value: {
              pointId: `sim.temp-${String(index)}`,
              value: 21.5 + index,
              ts: NOW,
              quality: 'good',
            },
          }}
        />
      ))}
    </Box>
  );
}

const meta = {
  title: 'Layout/ShellLayout',
  component: ShellLayout,
  parameters: { layout: 'fullscreen', route: '/' },
  args: {
    items,
    connection: 'online',
    username: 'oleksandr',
    onLogout: fn(),
    children: <Content />,
  },
} satisfies Meta<typeof ShellLayout>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Desktop: Story = {
  globals: { viewport: { value: 'desktop', isRotated: false } },
};

export const Tablet: Story = {
  globals: { viewport: { value: 'tablet', isRotated: false } },
};

export const Phone: Story = {
  globals: { viewport: { value: 'phone', isRotated: false } },
};

export const GroupSelected: Story = {
  parameters: { route: '/groups/heating' },
  globals: { viewport: { value: 'desktop', isRotated: false } },
};

export const Offline: Story = {
  args: { connection: 'offline' },
  globals: { viewport: { value: 'phone', isRotated: false } },
};
