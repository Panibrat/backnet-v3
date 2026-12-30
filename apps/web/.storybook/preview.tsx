import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import type { Preview } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router';
import '../src/i18n';
import { theme } from '../src/theme';

type Mode = 'light' | 'dark';

/** A story can set `parameters.route` to start on a given address. */
const routeOf = (parameters: Record<string, unknown>): string =>
  typeof parameters['route'] === 'string' ? parameters['route'] : '/';

const preview: Preview = {
  globalTypes: {
    mode: {
      description: 'Colour scheme',
      toolbar: {
        title: 'Theme',
        icon: 'circlehollow',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { mode: 'light' },
  parameters: {
    layout: 'padded',
    controls: { matchers: { color: /(background|color)$/i } },
    viewport: {
      options: {
        phone: { name: 'Phone', type: 'mobile', styles: { width: '375px', height: '740px' } },
        tablet: { name: 'Tablet', type: 'tablet', styles: { width: '768px', height: '1024px' } },
        desktop: { name: 'Desktop', type: 'desktop', styles: { width: '1280px', height: '800px' } },
      },
    },
  },
  decorators: [
    (Story, context) => {
      const mode: Mode = context.globals['mode'] === 'dark' ? 'dark' : 'light';
      // The scheme is fixed per mode (no setMode, no localStorage), so nothing can fight the toolbar.
      return (
        <ThemeProvider key={mode} theme={theme} defaultMode={mode} storageManager={null}>
          <CssBaseline />
          <MemoryRouter initialEntries={[routeOf(context.parameters)]}>
            <Story />
          </MemoryRouter>
        </ThemeProvider>
      );
    },
  ],
};

export default preview;
