import {
  Alert,
  Grid,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import {
  getDashboardSummary,
  getGoodsStatusStats,
} from '../../api/dashboardApi'
import DashboardPieChartCard from '../../components/DashboardPieChartCard'

type SummaryCardProps = {
  title: string
  value: number
}

function SummaryCard({ title, value }: SummaryCardProps) {
  return (
    <Paper sx={{ p: 3 }}>
      <Stack spacing={1}>
        <Typography color="text.secondary">
          {title}
        </Typography>

        <Typography variant="h4" sx={{fontWeight: "bold"}}>
          {value}
        </Typography>
      </Stack>
    </Paper>
  )
}

export default function AdminDashboardPage() {
  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['dashboardSummary'],
    queryFn: getDashboardSummary,
  })

  const goodsStatusQuery = useQuery({
  queryKey: ['dashboardGoodsStatus'],
  queryFn: getGoodsStatusStats,
})

  if (isLoading) {
    return <Typography>Loading dashboard...</Typography>
  }

  if (error || !data) {
    return <Alert severity="error">Failed to load dashboard.</Alert>
  }

  return (
    <Stack spacing={3}>
      <Typography variant="h4" sx={{fontWeight: "bold"}}>
        Dashboard
      </Typography>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <SummaryCard title="Total Users" value={data.totalUsers} />
        </Grid>

        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <SummaryCard title="Total Admins" value={data.totalAdmins} />
        </Grid>

        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <SummaryCard title="Total Goods" value={data.totalGoods} />
        </Grid>

        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <SummaryCard title="Total Orders" value={data.totalOrders} />
        </Grid>

       <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <SummaryCard title="Today Goods" value={data.todayGoods} />
        </Grid>

        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <SummaryCard title="Today Orders" value={data.todayOrders} />
        </Grid>

        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <SummaryCard title="Chat Messages" value={data.totalChatMessages} />
        </Grid>

        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <SummaryCard title="Collects" value={data.totalCollects} />
        </Grid>
      </Grid>
      <DashboardPieChartCard
        title="Goods Status"
        data={goodsStatusQuery.data ?? []}
      />
    </Stack>
  )
}