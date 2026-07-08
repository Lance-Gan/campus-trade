import { useQuery } from '@tanstack/react-query'
import { getCategories } from '../../api/categoryApi'
import { Box, Button, Chip, Container, Stack, Typography } from '@mui/material'
import { useNavigate } from 'react-router-dom'
import { clearLoginInfo, getUser, isLoggedIn } from '../../utils/auth'

export default function HomePage() {
  const navigate = useNavigate()
  const user = getUser()

  const { data, isLoading, error } = useQuery({
    queryKey: ['categories'],
    queryFn: getCategories,
  })

  const categories = data?.data ?? []

  const logout = () => {
    clearLoginInfo()
    navigate('/')
    window.location.reload()
  }

  return (
    <Container sx={{ py: 4 }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <Box>
          <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
            CampusTrade Campus Second-Hand Trading Platform
          </Typography>

          <Typography color="text.secondary" sx={{ mb: 3 }}>
            React + TypeScript + Spring Boot 4.1.0 + JPA New Project
          </Typography>
        </Box>

        <Stack direction="row" spacing={1}>
          {isLoggedIn() ? (
            <>
              <Chip label={`Hello, ${user?.nickname || user?.username}`} />
              <Button variant="outlined" onClick={logout}>
                Log Out
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => navigate('/login')}>Login</Button>
              <Button variant="contained" onClick={() => navigate('/register')}>
                Register
              </Button>
              <Button color="error" onClick={() => navigate('/admin/login')}>
                Admin
              </Button>
            </>
          )}
        </Stack>
      </Stack>

      <Typography variant="h6" gutterBottom>
        Product Categories
      </Typography>

      {isLoading && <Typography>Loading...</Typography>}

      {error && <Typography color="error">Failed to load categories</Typography>}

      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        {categories.map((item) => (
          <Chip key={item.id} label={item.name} clickable />
        ))}
      </Box>
    </Container>
  )
}