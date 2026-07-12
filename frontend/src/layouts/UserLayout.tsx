import {
  AppBar,
  Box,
  Button,
  Container,
  Stack,
  Toolbar,
  Typography,
} from '@mui/material'
import { Outlet, useNavigate } from 'react-router-dom'
import { clearLoginInfo, getUser, isAdmin, isLoggedIn } from '../utils/auth'
import { Badge } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { getUnreadChatCount } from '../api/chatApi'

export default function UserLayout() {
  const navigate = useNavigate()
  const user = getUser()

  const logout = () => {
    clearLoginInfo()
    navigate('/')
    window.location.reload()
  }
  const unreadChatQuery = useQuery({
  queryKey: ['unreadChatCount'],
  queryFn: getUnreadChatCount,
  enabled: isLoggedIn() && !isAdmin(),
})

  const unreadChatCount = unreadChatQuery.data ?? 0

  return (
    <Box>
      <AppBar position="static" color="default" elevation={1}>
        <Toolbar>
          <Typography
            variant="h6"
            sx={{
              cursor: 'pointer',
              mr: 4,
              fontWeight: 'bold',
            }}
            onClick={() => navigate('/')}
          >
            CampusTrade
          </Typography>

          <Stack direction="row" spacing={1} sx={{ flexGrow: 1 }}>
            <Button color="inherit" onClick={() => navigate('/')}>
              Home
            </Button>

            <Button color="inherit" onClick={() => navigate('/goods')}>
              Goods
            </Button>

            <Button color="inherit" onClick={() => navigate('/publish')}>
              Publish
            </Button>

            <Button
              color="inherit"
              onClick={() => navigate('/chat')}
              aria-label={
                unreadChatCount > 0
                  ? `Chat, ${unreadChatCount} unread messages`
                  : 'Chat'
              }
            >
              <Badge
                color="error"
                variant="dot"
                invisible={unreadChatCount === 0}
                overlap="rectangular"
                anchorOrigin={{
                  vertical: 'top',
                  horizontal: 'right',
                }}
              >
                Chat
              </Badge>
            </Button>
          </Stack>

          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: 'center' }}
          >
            {isLoggedIn() ? (
              <>
                <Typography variant="body2" color="text.secondary">
                  Hi, {user?.nickname || user?.username || 'User'}
                </Typography>

                {isAdmin() && (
                  <Button color="inherit" onClick={() => navigate('/admin')}>
                    Admin Dashboard
                  </Button>
                )}

                {!isAdmin() && (
                  <Button color="inherit" onClick={() => navigate('/user/goods')}>
                    My Goods
                  </Button>
                )}

                {!isAdmin() && (
                  <Button color="inherit" onClick={() => navigate('/user/collects')}>
                    My Collects
                  </Button>
                )}

                {!isAdmin() && (
                <Button color="inherit" onClick={() => navigate('/user/orders/buy')}>
                  Purchases
                </Button>
                )}

                {!isAdmin() && (
                  <Button color="inherit" onClick={() => navigate('/user/profile')}>
                    Profile
                  </Button>
                )}

                <Button color="inherit" onClick={logout}>
                  Logout
                </Button>
              </>
            ) : (
              <>
                <Button color="inherit" onClick={() => navigate('/login')}>
                  Login
                </Button>

                <Button variant="contained" onClick={() => navigate('/register')}>
                  Register
                </Button>

                <Button color="error" onClick={() => navigate('/admin/login')}>
                  Admin
                </Button>
              </>
            )}
          </Stack>
        </Toolbar>
      </AppBar>

      <Box
        component="main"
        sx={{
          minHeight: 'calc(100vh - 64px)',
          bgcolor: '#f7f7f7',
        }}
      >
        <Container maxWidth="lg" sx={{ py: 4 }}>
          <Outlet />
        </Container>
      </Box>
    </Box>
  )
}