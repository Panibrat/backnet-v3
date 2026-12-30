import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet } from 'react-router';
import { useAuth } from '../auth/auth-context';
import { usePointsStore } from '../store/points-store';

const CONNECTION_COLOR = { online: 'success', connecting: 'warning', offline: 'error' } as const;

export function AppShell() {
  const { t } = useTranslation();
  const { status, user, logout } = useAuth();
  const connection = usePointsStore((state) => state.connection);

  if (status === 'loading') return null;
  if (status === 'anonymous') return <Navigate to="/login" replace />;

  return (
    <Box sx={{ minHeight: '100dvh', bgcolor: 'background.default' }}>
      <AppBar position="sticky" color="default" elevation={1}>
        <Toolbar sx={{ gap: 2 }}>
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
            {user?.username}
          </Typography>
          <Button
            color="inherit"
            onClick={() => {
              void logout();
            }}
          >
            {t('nav.logout')}
          </Button>
        </Toolbar>
      </AppBar>
      <Container maxWidth="xl" component="main" sx={{ py: 3 }}>
        <Outlet />
      </Container>
    </Box>
  );
}
