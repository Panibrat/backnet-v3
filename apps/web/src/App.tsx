import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { LoginPage } from './auth/LoginPage';
import { AppShell } from './layout/AppShell';
import { PointsPage } from './points/PointsPage';

// Loaded on demand: the charting library is heavy and the first screen does not need it.
const PointHistoryPage = lazy(() =>
  import('./history/PointHistoryPage').then((module) => ({ default: module.PointHistoryPage })),
);

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<AppShell />}>
        <Route index element={<PointsPage />} />
        <Route path="groups/:groupId" element={<PointsPage />} />
        <Route
          path="points/:id/history"
          element={
            <Suspense fallback={null}>
              <PointHistoryPage />
            </Suspense>
          }
        />
      </Route>
    </Routes>
  );
}
