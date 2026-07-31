import MailOutlineIcon from '@mui/icons-material/MailOutlineOutlined'
import {
  AppBar,
  Badge,
  Box,
  Button,
  Container,
  Stack,
  Toolbar,
  Typography,
} from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { Outlet, useNavigate } from 'react-router-dom'
import { logoutApi } from '../api/authApi'
import { getUnreadChatCount } from '../api/chatApi'
import {
  getNotificationUnreadCount,
} from '../api/notificationApi'
import ChatSocketProvider from '../components/ChatSocketProvider'
import {
  clearLoginInfo,
  getUser,
  isAdmin,
  isLoggedIn,
  isUser,
} from '../utils/auth'
import { hasUnread } from '../utils/unread'

export default function UserLayout() {
  const navigate = useNavigate()
  const user = getUser()

  const logout = async () => {
    try {
      await logoutApi()
    } finally {
      clearLoginInfo()
      navigate('/')
      window.location.reload()
    }
  }

  const unreadChatQuery = useQuery({
    queryKey: ['unreadChatCount'],
    queryFn: getUnreadChatCount,
    enabled: isLoggedIn() && isUser(),
  })

  const unreadChatCount =
    unreadChatQuery.data ?? 0

  const notificationUnreadQuery = useQuery({
    queryKey: ['notificationUnreadCount'],
    queryFn: getNotificationUnreadCount,
    enabled: isLoggedIn() && isUser(),
  })

  const notificationUnreadCount =
    notificationUnreadQuery.data ?? 0

  return (
    <ChatSocketProvider>
      <Box>
        <AppBar
          position="static"
          color="default"
          elevation={1}
        >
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

            <Stack
              direction="row"
              spacing={1}
              sx={{ flexGrow: 1 }}
            >
              <Button
                color="inherit"
                onClick={() => navigate('/')}
              >
                Home
              </Button>

              <Button
                color="inherit"
                onClick={() => navigate('/goods')}
              >
                Goods
              </Button>

              <Button
                color="inherit"
                onClick={() => navigate('/publish')}
              >
                Publish
              </Button>

              {isLoggedIn() && isUser() && (
                <>
                  <Button
                    color="inherit"
                    onClick={() => navigate('/chat')}
                    aria-label={
                      unreadChatCount > 0
                        ? `Chat, ${
                            unreadChatCount > 99
                              ? '99+'
                              : unreadChatCount
                          } unread messages`
                        : 'Chat'
                    }
                  >
                    <Badge
                      badgeContent={unreadChatCount}
                      max={99}
                      color="error"
                      invisible={
                        !hasUnread(unreadChatCount)
                      }
                      overlap="rectangular"
                      anchorOrigin={{
                        vertical: 'top',
                        horizontal: 'right',
                      }}
                      sx={{
                        '& .MuiBadge-badge': {
                          minWidth: 16,
                          height: 16,
                          fontSize: 10,
                          padding: '0 4px',
                          top: 3,
                          right: -6,
                        },
                      }}
                    >
                      Chat
                    </Badge>
                  </Button>

                  <Button
                    color="inherit"
                    startIcon={
                      <Badge
                        badgeContent={
                          notificationUnreadCount
                        }
                        max={99}
                        color="error"
                        invisible={
                          notificationUnreadCount === 0
                        }
                        sx={{
                          '& .MuiBadge-badge': {
                            minWidth: 16,
                            height: 16,
                            fontSize: 10,
                            padding: '0 4px',
                          },
                        }}
                      >
                        <MailOutlineIcon />
                      </Badge>
                    }
                    onClick={() =>
                      navigate('/user/inbox')
                    }
                    aria-label={
                      notificationUnreadCount > 0
                        ? `Inbox, ${
                            notificationUnreadCount >
                            99
                              ? '99+'
                              : notificationUnreadCount
                          } unread notifications`
                        : 'Inbox'
                    }
                  >
                    Inbox
                  </Button>
                </>
              )}
            </Stack>

            <Stack
              direction="row"
              spacing={1}
              sx={{ alignItems: 'center' }}
            >
              {isLoggedIn() ? (
                <>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                  >
                    Hi,{' '}
                    {user?.nickname ||
                      user?.username ||
                      'User'}
                  </Typography>

                  {isAdmin() && (
                    <Button
                      color="inherit"
                      onClick={() =>
                        navigate('/admin')
                      }
                    >
                      Admin Dashboard
                    </Button>
                  )}

                  {isUser() && (
                    <Button
                      color="inherit"
                      onClick={() =>
                        navigate('/user/goods')
                      }
                    >
                      My Goods
                    </Button>
                  )}

                  {isUser() && (
                    <Button
                      color="inherit"
                      onClick={() =>
                        navigate('/user/collects')
                      }
                    >
                      My Collects
                    </Button>
                  )}

                  {isUser() && (
                    <Button
                      color="inherit"
                      onClick={() =>
                        navigate(
                          '/user/orders/buy',
                        )
                      }
                    >
                      Orders
                    </Button>
                  )}

                  {isUser() && (
                    <Button
                      color="inherit"
                      onClick={() =>
                        navigate('/user/profile')
                      }
                    >
                      Profile
                    </Button>
                  )}

                  <Button
                    color="inherit"
                    onClick={logout}
                  >
                    Logout
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    color="inherit"
                    onClick={() =>
                      navigate('/login')
                    }
                  >
                    Login
                  </Button>

                  <Button
                    variant="contained"
                    onClick={() =>
                      navigate('/register')
                    }
                  >
                    Register
                  </Button>

                  <Button
                    color="error"
                    onClick={() =>
                      navigate('/admin/login')
                    }
                  >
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
            minHeight:
              'calc(100vh - 64px)',
            bgcolor: '#f7f7f7',
          }}
        >
          <Container
            maxWidth="lg"
            sx={{ py: 4 }}
          >
            <Outlet />
          </Container>
        </Box>
      </Box>
    </ChatSocketProvider>
  )
}