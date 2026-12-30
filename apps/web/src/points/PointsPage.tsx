import type { PointGroup } from '../store/points-store';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { usePointsStore } from '../store/points-store';
import { UNGROUPED } from './group-path';
import { PointCard } from './PointCard';

const matches = (group: PointGroup, segment: string): boolean =>
  (group.id ?? UNGROUPED) === segment;

/** All point groups, or the single group named by the `/groups/:groupId` route. */
export function PointsPage() {
  const { t } = useTranslation();
  const { groupId } = useParams();
  const allGroups = usePointsStore((state) => state.groups);
  const groups = groupId === undefined ? allGroups : allGroups.filter((g) => matches(g, groupId));

  if (allGroups.length === 0) return <Alert severity="info">{t('points.empty')}</Alert>;
  if (groups.length === 0) return <Alert severity="warning">{t('points.groupNotFound')}</Alert>;

  return (
    <Box sx={{ display: 'grid', gap: 4 }}>
      {groups.map((group) => (
        <Box
          component="section"
          key={group.id ?? 'ungrouped'}
          aria-labelledby={`group-${group.id ?? 'other'}`}
        >
          <Typography
            variant="h5"
            component="h2"
            id={`group-${group.id ?? 'other'}`}
            sx={{ mb: 2 }}
          >
            {group.id === undefined
              ? t('points.otherGroup')
              : t(`groups.${group.id}`, { defaultValue: group.id })}
          </Typography>
          <Box
            sx={{
              display: 'grid',
              gap: 2,
              gridTemplateColumns: {
                xs: '1fr',
                sm: 'repeat(2, minmax(0, 1fr))',
                lg: 'repeat(3, minmax(0, 1fr))',
                xl: 'repeat(4, minmax(0, 1fr))',
              },
            }}
          >
            {group.pointIds.map((id) => (
              <PointCard key={id} pointId={id} />
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
