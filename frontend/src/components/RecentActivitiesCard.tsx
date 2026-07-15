import {
  Chip,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import type { DashboardActivity } from '../api/dashboardApi'
import { formatDateTime } from '../utils/format'

type RecentActivitiesCardProps = {
  activities: DashboardActivity[]
}

function getActivityColor(type: DashboardActivity['type']) {
  if (type === 'GOODS') {
    return 'primary'
  }

  if (type === 'ORDER') {
    return 'success'
  }

  return 'info'
}

export default function RecentActivitiesCard({
  activities,
}: RecentActivitiesCardProps) {
  return (
    <Paper sx={{ p: 3 }}>
      <Stack spacing={2}>
        <Typography variant="h6" sx={{fontWeight: "bold"}}>
          Recent Activities
        </Typography>

        {activities.length === 0 ? (
          <Typography color="text.secondary">
            No recent activities.
          </Typography>
        ) : (
          <Stack spacing={1.5}>
            {activities.map((activity, index) => (
              <Stack
                key={`${activity.type}-${activity.title}-${index}`}
                direction="row"
                spacing={2}
                sx={{
                  alignItems: "center",
                  justifyContent: "space-between",
                  borderBottom: '1px solid',
                  borderColor: 'divider',
                  pb: 1.5,
                }}
              >
                <Stack spacing={0.5} sx={{ minWidth: 0 }}>
                  <Stack direction="row" spacing={1} sx={{alignItems: "center"}}>
                    <Chip
                      label={activity.type}
                      size="small"
                      color={getActivityColor(activity.type)}
                    />

                    <Typography sx={{fontWeight: "bold"}} noWrap>
                      {activity.title}
                    </Typography>
                  </Stack>

                  <Typography color="text.secondary" noWrap>
                    {activity.description}
                  </Typography>
                </Stack>

                <Typography color="text.secondary" sx={{whiteSpace: "nowrap"}}>
                  {formatDateTime(activity.createdAt)}
                </Typography>
              </Stack>
            ))}
          </Stack>
        )}
      </Stack>
    </Paper>
  )
}