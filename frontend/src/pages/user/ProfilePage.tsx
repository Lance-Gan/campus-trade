import {
  Button,
  Card,
  CardContent,
  Divider,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import { useNavigate } from 'react-router-dom'
import { getUser } from '../../utils/auth'

export default function ProfilePage() {
  const navigate = useNavigate()
  const user = getUser()

  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 3 }}>
        <Typography variant="h4" sx={{ fontWeight: 'bold' }} gutterBottom>
          Profile
        </Typography>

        <Typography color="text.secondary">
          Manage your account, goods, collects, addresses, and orders.
        </Typography>
      </Paper>

      <Paper sx={{ p: 3 }}>
        <Typography variant="h6" sx={{ fontWeight: 'bold' }} gutterBottom>
          Account Information
        </Typography>

        <Divider sx={{ mb: 2 }} />

        <Stack spacing={1}>
          <Typography>
            <strong>Username:</strong> {user?.username || '-'}
          </Typography>

          <Typography>
            <strong>Nickname:</strong> {user?.nickname || '-'}
          </Typography>

          <Typography>
            <strong>Role:</strong> {user?.role || '-'}
          </Typography>
        </Stack>
      </Paper>

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
        <Card sx={{ flex: 1 }}>
          <CardContent>
            <Typography variant="h6" sx={{ fontWeight: 'bold' }} gutterBottom>
              My Goods
            </Typography>

            <Typography color="text.secondary" sx={{ mb: 2 }}>
              View and manage the goods you have published.
            </Typography>

            <Button variant="contained" onClick={() => navigate('/user/goods')}>
              Open My Goods
            </Button>
          </CardContent>
        </Card>

        <Card sx={{ flex: 1 }}>
          <CardContent>
            <Typography variant="h6" sx={{ fontWeight: 'bold' }} gutterBottom>
              My Collects
            </Typography>

            <Typography color="text.secondary" sx={{ mb: 2 }}>
              View the goods you have collected.
            </Typography>

            <Button variant="contained" onClick={() => navigate('/user/collects')}>
              Open My Collects
            </Button>
          </CardContent>
        </Card>

        <Card sx={{ flex: 1 }}>
          <CardContent>
            <Typography variant="h6" sx={{ fontWeight: 'bold' }} gutterBottom>
              My Addresses
            </Typography>

            <Typography color="text.secondary" sx={{ mb: 2 }}>
              Manage your delivery and contact addresses.
            </Typography>

            <Button variant="contained" onClick={() => navigate('/user/addresses')}>
              Open My Addresses
            </Button>
          </CardContent>
        </Card>

        <Card sx={{ flex: 1 }}>
            <CardContent>

            <Typography variant="h6" sx={{ fontWeight: 'bold' }} gutterBottom>
                Purchases
            </Typography>

            <Typography color="text.secondary" sx={{ mb: 2 }}>
                View the orders you have placed.
            </Typography>

            <Button variant="contained" onClick={() => navigate('/user/orders/buy')}>
                Open Purchases
            </Button>
            </CardContent>
        </Card>

        <Card sx={{ flex: 1 }}>
            <CardContent>
            <Typography variant="h6" sx={{ fontWeight: 'bold' }} gutterBottom>
                Sales
            </Typography>

            <Typography color="text.secondary" sx={{ mb: 2 }}>
                View the orders from buyers.
            </Typography>

            <Button variant="contained" onClick={() => navigate('/user/orders/sell')}>
                Open Sales
            </Button>
            </CardContent>
        </Card>
      </Stack>
    </Stack>
  )
}