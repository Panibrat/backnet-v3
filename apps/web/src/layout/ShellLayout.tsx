import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import SvgIcon from '@mui/material/SvgIcon';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useMatch } from 'react-router';
import type { ConnectionState } from '../store/points-store';

export interface NavItem {
  id: string;
  label: string;
  to: string;
}

interface ShellLayoutProps {
  items: readonly NavItem[];
  connection: ConnectionState;
  username?: string | undefined;
  onLogout: () => void;
  children: ReactNode;
}

const DRAWER_WIDTH = 240;
const CONNECTION_COLOR = { online: 'success', connecting: 'warning', offline: 'error' } as const;

function MenuIcon() {
  return (
    <SvgIcon>
      <path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" />
    </SvgIcon>
  );
}

function NavEntry({ item, onNavigate }: { item: NavItem; onNavigate?: (() => void) | undefined }) {
  const selected = useMatch({ path: item.to, end: true }) !== null;
  return (
    <ListItemButton
      component={RouterLink}
      to={item.to}
      selected={selected}
      aria-current={selected ? 'page' : undefined}
      onClick={onNavigate}
    >
      <ListItemText primary={item.label} />
    </ListItemButton>
  );
}

function NavList({
  items,
  onNavigate,
}: {
  items: readonly NavItem[];
  onNavigate?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  return (
    <nav aria-label={t('nav.sections')}>
      <List>
        {items.map((item) => (
          <NavEntry key={item.id} item={item} onNavigate={onNavigate} />
        ))}
      </List>
    </nav>
  );
}

/**
 * Page frame: a permanent side menu from the `md` breakpoint up, and a slide-in menu
 * behind a button on phones. Pure layout: data comes in through props.
 */
export function ShellLayout({ items, connection, username, onLogout, children }: ShellLayoutProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <Box sx={{ minHeight: '100dvh', bgcolor: 'background.default' }}>
      <AppBar
        position="fixed"
        color="default"
        elevation={1}
        sx={{ zIndex: (theme) => theme.zIndex.drawer + 1 }}
      >
        <Toolbar sx={{ gap: 1 }}>
          <IconButton
            color="inherit"
            edge="start"
            aria-label={t('nav.menu')}
            onClick={() => {
              setOpen(true);
            }}
            sx={{ display: { md: 'none' } }}
          >
            <MenuIcon />
          </IconButton>
          <Typography variant="h6" component="span" sx={{ flexGrow: 1 }}>
            {t('appName')}
          </Typography>
          <Chip
            size="small"
            color={CONNECTION_COLOR[connection]}
            variant="outlined"
            label={t(`connection.${connection}`)}
          />
          <Typography sx={{ display: { xs: 'none', sm: 'block' } }} color="text.secondary">
            {username}
          </Typography>
          <Button color="inherit" onClick={onLogout}>
            {t('nav.logout')}
          </Button>
        </Toolbar>
      </AppBar>

      <Drawer
        variant="permanent"
        sx={{
          display: { xs: 'none', md: 'block' },
          width: DRAWER_WIDTH,
          flexShrink: 0,
          '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' },
        }}
      >
        <Toolbar />
        <NavList items={items} />
      </Drawer>
      <Drawer
        variant="temporary"
        open={open}
        onClose={() => {
          setOpen(false);
        }}
        sx={{
          display: { xs: 'block', md: 'none' },
          '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' },
        }}
      >
        <Toolbar />
        <NavList
          items={items}
          onNavigate={() => {
            setOpen(false);
          }}
        />
      </Drawer>

      <Box sx={{ ml: { md: `${String(DRAWER_WIDTH)}px` } }}>
        <Toolbar />
        <Container maxWidth="xl" component="main" sx={{ py: 3 }}>
          {children}
        </Container>
      </Box>
    </Box>
  );
}
