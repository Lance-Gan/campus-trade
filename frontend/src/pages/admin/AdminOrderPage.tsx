import {
  Alert,
  Chip,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { getAdminOrders, type OrderStatus } from '../../api/orderApi'
import { formatDateTime } from '../../utils/format'
import SearchBar from '../../components/SearchBar'
import {
  matchesOrderSearch,
  orderSearchOptions,
  type OrderSearchField,
} from '../../utils/orderSearch'
import { getOrderStatusColor } from '../../utils/orderStatus'
import AdminFilterPanel from '../../components/admin/AdminFilterPanel'
import AdminPageHeader from '../../components/admin/AdminPageHeader'
import AdminTableCard from '../../components/admin/AdminTableCard'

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
    <AdminPageHeader
      title="Order Management"
      description="Search and review all platform orders."
    />

    {error && (
      <Alert severity="error">
        Failed to load orders.
      </Alert>
    )}

    <AdminFilterPanel
      resultCount={filteredOrders.length}
      totalCount={orders.length}
    >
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
      >
        <TextField
          select
          size="small"
          label="Status"
          value={status}
          onChange={(event) =>
            setStatus(
              event.target.value as OrderStatus | 'ALL'
            )
          }
          sx={{
            width: {
              xs: '100%',
              sm: 240,
            },
          }}
        >
          {statusOptions.map((item) => (
            <MenuItem key={item} value={item}>
              {item}
            </MenuItem>
          ))}
        </TextField>
      </SearchBar>
    </AdminFilterPanel>

    {isLoading ? (
      <Typography>Loading orders...</Typography>
    ) : (
      <AdminTableCard>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Order No</TableCell>
              <TableCell>Goods</TableCell>
              <TableCell>Buyer</TableCell>
              <TableCell>Seller</TableCell>
              <TableCell>Price</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Updated</TableCell>
            </TableRow>
          </TableHead>

          <TableBody>
            {filteredOrders.map((order) => (
              <TableRow key={order.id} hover>
                <TableCell>{order.orderNo}</TableCell>
                <TableCell>{order.goodsTitle}</TableCell>
                <TableCell>{order.buyerName}</TableCell>
                <TableCell>{order.sellerName}</TableCell>
                <TableCell>${order.amount}</TableCell>
                <TableCell>
                  <Chip
                    label={order.status}
                    size="small"
                    color={getOrderStatusColor(order.status)}
                  />
                </TableCell>
                <TableCell>
                  {formatDateTime(order.updatedAt)}
                </TableCell>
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
      </AdminTableCard>
    )}
  </Stack>
)
}