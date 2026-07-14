import {
  Paper,
  Tab,
  Tabs,
} from '@mui/material'
import {
  useLocation,
  useNavigate,
} from 'react-router-dom'

export default function UserOrderTabs() {
  const location = useLocation()
  const navigate = useNavigate()

  const currentTab = location.pathname.startsWith( '/user/orders/sell',)
    ? 'sales'
    : 'purchases'

  const handleChange = (
    _event: React.SyntheticEvent,
    value: 'purchases' | 'sales',
  ) => {
    if (value === 'purchases') {
      navigate('/user/orders/buy')
      return
    }

    navigate('/user/orders/sell')
  }

  return (
    <Paper variant="outlined">
      <Tabs value={currentTab} onChange={handleChange} aria-label="Order type">
        <Tab
          value="purchases"
          label="Purchases"
        />

        <Tab
          value="sales"
          label="Sales"
        />
      </Tabs>
    </Paper>
  )
}