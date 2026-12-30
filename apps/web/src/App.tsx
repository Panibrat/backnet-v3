import { Route, Routes } from 'react-router';
import { LoginPage } from './auth/LoginPage';
import { AppShell } from './layout/AppShell';
import { PointsPage } from './points/PointsPage';

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<AppShell />}>
        <Route index element={<PointsPage />} />
      </Route>
    </Routes>
  );
}
