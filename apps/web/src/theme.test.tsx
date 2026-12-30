import { ThemeProvider, useTheme } from '@mui/material/styles';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { theme } from './theme';

function Mode() {
  return <span data-testid="mode">{useTheme().palette.mode}</span>;
}

afterEach(() => {
  window.localStorage.clear();
});

// Storybook forces the scheme this way (see .storybook/preview.tsx).
describe('forced colour scheme', () => {
  it.each(['light', 'dark'] as const)('renders %s regardless of stored or system mode', (mode) => {
    window.localStorage.setItem('mui-mode', mode === 'dark' ? 'light' : 'dark');
    const { rerender } = render(
      <ThemeProvider key={mode} theme={theme} defaultMode={mode} storageManager={null}>
        <Mode />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('mode')).toHaveTextContent(mode);

    rerender(
      <ThemeProvider key={mode} theme={theme} defaultMode={mode} storageManager={null}>
        <Mode />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('mode')).toHaveTextContent(mode);
  });
});
