import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as realtime from '../realtime/socket';
import { groupPath, UNGROUPED } from '../points/group-path';
import { usePointsStore } from '../store/points-store';
import { fakeServer, fixturePoints, renderApp, writer } from '../test/utils';

vi.mock('../realtime/socket', () => ({ startRealtime: vi.fn(() => vi.fn()) }));

const signedIn = () =>
  fakeServer({
    'GET /api/auth/me': { body: { user: writer } },
    'GET /api/points': { body: fixturePoints },
  });

beforeEach(() => {
  usePointsStore.getState().reset();
  vi.mocked(realtime.startRealtime).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// jsdom applies @media rules regardless of width, so it renders the desktop layout
// (permanent side menu) and hides the phone menu button from the accessibility tree.
describe('side menu (desktop layout)', () => {
  it('lists all points and every group the user can see', async () => {
    signedIn();
    renderApp('/');
    await screen.findByRole('heading', { name: 'Клімат' });

    const nav = screen.getByRole('navigation', { name: 'Розділи' });
    expect(within(nav).getByRole('link', { name: 'Усі точки' })).toHaveAttribute('href', '/');
    expect(within(nav).getByRole('link', { name: 'Опалення' })).toHaveAttribute(
      'href',
      '/groups/heating',
    );
    expect(within(nav).getByRole('link', { name: 'Ворота' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Усі точки' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows one group when it is chosen and keeps the live connection', async () => {
    signedIn();
    renderApp('/');
    await screen.findByRole('heading', { name: 'Клімат' });

    await userEvent.setup().click(
      within(screen.getByRole('navigation', { name: 'Розділи' })).getByRole('link', {
        name: 'Опалення',
      }),
    );

    expect(await screen.findByRole('heading', { name: 'Опалення' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Клімат' })).not.toBeInTheDocument();
    expect(realtime.startRealtime).toHaveBeenCalledTimes(1);
  });
});

describe('phone menu', () => {
  const modal = () => document.querySelector('.MuiDrawer-modal');

  it('opens from the menu button and closes after choosing a section', async () => {
    signedIn();
    renderApp('/');
    await screen.findByRole('heading', { name: 'Клімат' });
    const user = userEvent.setup();
    expect(modal()).toBeNull();

    await user.click(screen.getByLabelText('Меню'));
    expect(modal()).not.toBeNull();

    // The phone menu is display:none in jsdom (see above), so it is queried by text.
    const menu = modal();
    if (menu === null) throw new Error('phone menu did not open');
    await user.click(within(menu as HTMLElement).getByText('Ворота'));
    expect(await screen.findByRole('heading', { name: 'Ворота' })).toBeInTheDocument();
    await waitFor(() => {
      expect(modal()).toBeNull();
    });
  });
});

describe('group routes', () => {
  it('opens a group directly from its address', async () => {
    signedIn();
    renderApp('/groups/heating');
    expect(await screen.findByRole('heading', { name: 'Опалення' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Ворота' })).not.toBeInTheDocument();
  });

  it('reports an unknown group', async () => {
    signedIn();
    renderApp('/groups/nope');
    expect(
      await screen.findByText('Такого розділу немає або у вас немає до нього доступу'),
    ).toBeInTheDocument();
  });

  it('builds addresses, with a reserved segment for ungrouped points', () => {
    expect(groupPath('heating')).toBe('/groups/heating');
    expect(groupPath(undefined)).toBe(`/groups/${UNGROUPED}`);
    expect(groupPath('a b')).toBe('/groups/a%20b');
  });
});
