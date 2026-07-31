import {
  AppBar,
  Box,
  Button,
  Divider,
  Drawer,
  List,
  ListItemButton,
  ListItemText,
  Toolbar,
  Typography,
} from '@mui/material'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { clearLoginInfo, getUser } from '../utils/auth'

const drawerWidth = 240

const menuItems = [
  { label: 'Dashboard', path: '/admin' },
  { label: 'Users', path: '/admin/users' },
  { label: 'Admin Accounts', path: '/admin/accounts' },
  { label: 'Notices', path: '/admin/notices' },
  { label: 'Banners', path: '/admin/banners' },
  { label: 'Categories', path: '/admin/categories' },
  { label: 'Goods', path: '/admin/goods' },
  { label: 'Collects', path: '/admin/collects' },
  { label: 'Addresses', path: '/admin/addresses' },
  { label: 'Orders', path: '/admin/orders' },
  { label: 'Chats', path: '/admin/chats' },
  { label: 'Notifications', path: '/admin/notifications' },
]

export default function AdminLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const user = getUser()

  const logout = () => {
    clearLoginInfo()
    navigate('/admin/login')
  }

  const isSelected = (path: string) => {
    if (path === '/admin') {
      return location.pathname === '/admin'
    }

    return location.pathname.startsWith(path)
  }

  return (
    <Box sx={{ display: 'flex' }}>
      <AppBar
        position="fixed"
        color="default"
        elevation={1}
        sx={{ zIndex: (theme) => theme.zIndex.drawer + 1 }}
      >
        <Toolbar>
          <Typography variant="h6"  sx={{flexGrow: 1, fontWeight: 'bold', }}
>
            CampusTrade Admin
          </Typography>

          <Typography variant="body2" color="text.secondary" sx={{ mr: 2 }}>
            {user?.nickname || user?.username || 'Admin'}
          </Typography>

          <Button color="error" variant="outlined" onClick={logout}>
            Logout
          </Button>
        </Toolbar>
      </AppBar>

      <Drawer
        variant="permanent"
        sx={{
          width: drawerWidth,
          flexShrink: 0,
          [`& .MuiDrawer-paper`]: {
            width: drawerWidth,
            boxSizing: 'border-box',
          },
        }}
      >
        <Toolbar />

        <Box sx={{ overflow: 'auto' }}>
          <List>
            {menuItems.map((item) => (
              <ListItemButton
                key={item.path}
                selected={isSelected(item.path)}
                onClick={() => navigate(item.path)}
              >
                <ListItemText primary={item.label} />
              </ListItemButton>
            ))}
          </List>

          <Divider />

          <List>
            <ListItemButton onClick={() => navigate('/')}>
              <ListItemText primary="Back to Site" />
            </ListItemButton>
          </List>
        </Box>
      </Drawer>

      <Box
        component="main"
        sx={{
          flexGrow: 1,
          minHeight: '100vh',
          bgcolor: '#f7f7f7',
          p: 3,
        }}
      >
        <Toolbar />
        <Outlet />
      </Box>
    </Box>
  )
}