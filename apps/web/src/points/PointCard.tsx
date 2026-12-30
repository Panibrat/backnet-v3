import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/auth-context';
import { usePoint } from '../store/points-store';
import { PointTile } from './PointTile';
import type { WriteValue } from './WriteControl';
import { writeErrorMessage } from './write-errors';

interface Notice {
  severity: 'success' | 'error';
  text: string;
}

export const PointCard = memo(function PointCard({ pointId }: { pointId: string }) {
  const { t } = useTranslation();
  const { user, sessionExpired } = useAuth();
  const point = usePoint(pointId);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>(undefined);

  if (point === undefined) return null;

  const canWrite = user?.canWrite === true && point.access === 'rw';

  const write = async (value: WriteValue): Promise<boolean> => {
    setBusy(true);
    try {
      await api.write(point.id, value);
      setNotice({ severity: 'success', text: t('write.saved') });
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) sessionExpired();
      setNotice({ severity: 'error', text: writeErrorMessage(error, t) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PointTile point={point} canWrite={canWrite} busy={busy} onWrite={write} />
      <Snackbar
        open={notice !== undefined}
        autoHideDuration={4000}
        onClose={() => {
          setNotice(undefined);
        }}
      >
        {notice === undefined ? undefined : (
          <Alert severity={notice.severity} variant="filled">
            {notice.text}
          </Alert>
        )}
      </Snackbar>
    </>
  );
});
