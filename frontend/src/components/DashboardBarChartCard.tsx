import {
  Box,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { CountItem } from '../api/dashboardApi'

type DashboardBarChartCardProps = {
  title: string
  data: CountItem[]
}

export default function DashboardBarChartCard({
  title,
  data,
}: DashboardBarChartCardProps) {
  const visibleData = data.filter((item) => item.value > 0)

  return (
    <Paper sx={{ p: 3, height: 360 }}>
      <Stack spacing={2} sx={{ height: '100%' }}>
        <Typography variant="h6" sx={{fontWeight: "bold"}}>
          {title}
        </Typography>

        {visibleData.length === 0 ? (
          <Box
            sx={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Typography color="text.secondary">
              No data available.
            </Typography>
          </Box>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={visibleData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="value" fill="#1976d2" />
            </BarChart>
          </ResponsiveContainer>
        )}
      </Stack>
    </Paper>
  )
}