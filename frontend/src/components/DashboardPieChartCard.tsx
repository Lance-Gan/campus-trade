import {
  Box,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts'
import type { CountItem } from '../api/dashboardApi'

type DashboardPieChartCardProps = {
  title: string
  data: CountItem[]
}

const chartColors = [
  '#1976d2',
  '#2e7d32',
  '#ed6c02',
  '#9c27b0',
  '#0288d1',
  '#d32f2f',
  '#6d4c41',
  '#455a64',
]

export default function DashboardPieChartCard({
  title,
  data,
}: DashboardPieChartCardProps) {
  const visibleData = data.filter((item) => item.value > 0)
  const total = visibleData.reduce((sum, item) => sum + item.value, 0)

  return (
    <Paper sx={{ p: 3, height: 360 }}>
      <Stack spacing={2} sx={{ height: '100%' }}>
        <Typography variant="h6" sx={{fontWeight: "bold"}}>
          {title}
        </Typography>

        {total === 0 ? (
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
            <PieChart>
              <Pie
                data={visibleData}
                dataKey="value"
                nameKey="name"
                outerRadius={110}
                label
              >
                {visibleData.map((item, index) => (
                  <Cell
                    key={item.name}
                    fill={chartColors[index % chartColors.length]}
                  />
                ))}
              </Pie>

              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        )}
      </Stack>
    </Paper>
  )
}