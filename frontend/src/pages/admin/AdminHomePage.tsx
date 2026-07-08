import { Box, Button, Container, Paper, Typography } from '@mui/material'
import { useNavigate } from 'react-router-dom'
import { clearLoginInfo, getUser } from '../../utils/auth'

export default function AdminHomePage() {
  const navigate = useNavigate()
  const user = getUser()

  const logout = () => {
    clearLoginInfo()
    navigate('/admin/login')
  }

  return (
    <Container sx={{ py: 4 }}>
      <Paper sx={{ p: 4 }}>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
          Admin Dashboard Home
        </Typography>

        <Typography color="text.secondary">
          Current admin: {user?.nickname || user?.username || 'Unknown'}
        </Typography>

        <Typography sx={{ mt: 3 }}>
          This page will later display the total number of users, products, orders, and statistical charts.
        </Typography>

        <Box sx={{ mt: 3 }}>
          <Button variant="outlined" color="error" onClick={logout}>
            Log Out
          </Button>
        </Box>
      </Paper>
    </Container>
  )
}