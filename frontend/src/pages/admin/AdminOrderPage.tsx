import {
  Alert,
  Chip,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
  Button
} from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { getAdminOrders, type OrderStatus } from '../../api/orderApi'
import { formatDateTime } from '../../utils/format'
import { useNavigate } from 'react-router-dom'
import SearchBar from '../../components/SearchBar'
import {
  matchesOrderSearch,
  orderSearchOptions,
  type OrderSearchField,
} from '../../utils/orderSearch'
import { getOrderStatusColor } from '../../utils/orderStatus'

const statusOptions: Array<OrderStatus | 'ALL'> = [
  'ALL',
  'WAIT_SELLER_CONFIRM',
  'WAIT_DELIVERY',
  'WAIT_RECEIVE',
  'FINISHED',
  'CANCELLED',
]

export default function AdminOrderPage() {
  const [status, setStatus] = useState<OrderStatus | 'ALL'>('ALL')
  const [keyword, setKeyword] = useState('')
  const navigate = useNavigate()
  const [searchField, setSearchField] = useState<OrderSearchField>('ORDER_NO')

  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['adminOrders'],
    queryFn: getAdminOrders,
  })

  const orders = data ?? []

  const filteredOrders = orders.filter((order) => {
  const matchesStatus = status === 'ALL' ? true : order.status === status
  const matchesKeyword = matchesOrderSearch(order, searchField, keyword)

  return matchesStatus && matchesKeyword
})

  return (
    <Stack spacing={3}>
      <Typography variant="h4" sx={{ fontWeight: 'bold' }}>
        Order Management
      </Typography>

      <Paper sx={{ p: 3 }}>
        <Stack spacing={2} sx={{ mb: 2 }}>
            <TextField
                select
                label="Status"
                value={status}
                sx={{ maxWidth: 260 }}
                onChange={(event) => setStatus(event.target.value as OrderStatus | 'ALL')}
            >
                {statusOptions.map((item) => (
                <MenuItem key={item} value={item}>
                    {item}
                </MenuItem>
                ))}
            </TextField>

            <SearchBar
                field={searchField}
                keyword={keyword}
                options={orderSearchOptions}
                placeholder="Enter order keyword"
                onFieldChange={setSearchField}
                onKeywordChange={setKeyword}
                onReset={() => {
                setSearchField('ORDER_NO')
                setKeyword('')
                setStatus('ALL')
                }}
            />
            </Stack>

        {isLoading && <Typography>Loading orders...</Typography>}

        {error && <Alert severity="error">Failed to load orders.</Alert>}

        {!isLoading && !error && (
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Order No</TableCell>
                <TableCell>Goods</TableCell>
                <TableCell>Buyer</TableCell>
                <TableCell>Seller</TableCell>
                <TableCell>Price</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Updated At</TableCell>
              </TableRow>
            </TableHead>

            <TableBody>
              {filteredOrders.map((order) => (
                <TableRow key={order.id}>
                  <TableCell>{order.orderNo}</TableCell>
                  <TableCell>
                    <Button
                        variant="text"
                        sx={{ textTransform: 'none' }}
                        onClick={() => navigate(`/admin/orders/${order.id}`)}
                    >
                        {order.goodsTitle}
                    </Button>
                  </TableCell>
                  <TableCell>{order.buyerName}</TableCell>
                  <TableCell>{order.sellerName}</TableCell>
                  <TableCell>${order.amount}</TableCell>
                  <TableCell>
                    <Chip label={order.status} color={getOrderStatusColor(order.status)} size="small"/>
                  </TableCell>
                  <TableCell>{formatDateTime(order.updatedAt)}</TableCell>
                </TableRow>
              ))}

              {filteredOrders.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7}>
                    <Typography color="text.secondary">
                      No orders found.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </Paper>
    </Stack>
  )
}