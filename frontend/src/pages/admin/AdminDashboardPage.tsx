import { Box, Paper, Stack, Typography } from '@mui/material'

const cards = [
  { title: 'Users', value: '-' },
  { title: 'Admins', value: '-' },
  { title: 'Goods', value: '-' },
  { title: 'Orders', value: '-' },
]

export default function AdminDashboardPage() {
  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
          Dashboard
        </Typography>

        <Typography color="text.secondary">
          Platform overview and statistics will be connected to real backend data later.
        </Typography>
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 2 }}>
        {cards.map((card) => (
          <Paper key={card.title} sx={{ p: 3 }}>
            <Typography color="text.secondary" gutterBottom>
              {card.title}
            </Typography>

            <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
              {card.value}
            </Typography>
          </Paper>
        ))}
      </Box>

      <Paper sx={{ p: 4 }}>
        <Typography variant="h5" component="h2" sx={{ fontWeight: 'bold' }} gutterBottom>
          Statistics Area
        </Typography>

        <Typography color="text.secondary">
          Charts for goods categories, order status, weekly goods, and weekly orders will be added later.
        </Typography>
      </Paper>
    </Stack>
  )
}