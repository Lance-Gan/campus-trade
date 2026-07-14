import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  buyerReceiveOrder,
  cancelOrder,
  deleteOrderRecord,
  getBuyOrders,
  type Order,
} from '../../api/orderApi'
import SearchBar from '../../components/SearchBar'
import { formatDateTime } from '../../utils/format'
import {
  matchesOrderSearch,
  orderSearchOptions,
  type OrderSearchField,
} from '../../utils/orderSearch'
import { getOrderStatusColor } from '../../utils/orderStatus'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'
import UserOrderTabs from '../../components/UserOrderTabs'


export default function BuyOrdersPage() {
  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['buyOrders'],
    queryFn: getBuyOrders,
  })

  const orders = data ?? []

  const [keyword, setKeyword] = useState('')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [searchField, setSearchField] = useState<OrderSearchField>('ORDER_NO')  
  const {confirm,confirmDialog,} = useConfirmDialog() 
  
  const refreshOrders = () => {
  queryClient.invalidateQueries({ queryKey: ['buyOrders'] })
  queryClient.invalidateQueries({ queryKey: ['sellOrders'] })
  queryClient.invalidateQueries({ queryKey: ['myGoods'] })
  queryClient.invalidateQueries({ queryKey: ['goods'] })
}

    const cancelMutation = useMutation({
        mutationFn: cancelOrder,
        onSuccess: refreshOrders,
    })

    const buyerReceiveMutation = useMutation({
        mutationFn: buyerReceiveOrder,
        onSuccess: refreshOrders,
    })

    const deleteMutation = useMutation({
        mutationFn: deleteOrderRecord,
        onSuccess: refreshOrders,
    })

    const filteredOrders = orders.filter((order) =>
      matchesOrderSearch(order, searchField, keyword)
    )

    const handleDeleteOrderRecord = (order: Order,) => {
        confirm({
            title: 'Delete order record',
            message:
            `Delete order record ` +
            `"${order.orderNo}" from Purchases? ` +
            'The seller and administrators will still retain their records.',
            confirmText: 'Delete',
            color: 'error',
            onConfirm: () => {
            deleteMutation.mutate(order.id)
            },
        })
        }

  return (
    <>
    <Stack spacing={3}>
        <Box>
            <Typography variant="h4" sx={{fontWeight: "bold"}}>
                Orders
            </Typography>

            <Typography color="text.secondary">
                Manage your purchases and sales.
            </Typography>
        </Box>

        <UserOrderTabs />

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
        }}
      />

      {isLoading && <Typography>Loading orders...</Typography>}

      {error && <Alert severity="error">Failed to load orders.</Alert>}

      {!isLoading && !error && (
        <Stack spacing={2}>
          {filteredOrders.map((order) => (
            <Paper key={order.id} sx={{ p: 2 }}>
              <Stack direction="row" spacing={2}>
                <Box
                    component="img"
                    src={order.goodsImage || 'https://placehold.co/120x80?text=No+Image'}
                    alt={order.goodsTitle}
                    onClick={() => navigate(`/user/orders/${order.id}`)}
                    sx={{
                        width: 120,
                        height: 80,
                        objectFit: 'cover',
                        borderRadius: 1,
                        cursor: 'pointer',
                    }}
                />

                <Box sx={{ flexGrow: 1 }}>
                  <Typography
                    sx={{ fontWeight: "bold", cursor: 'pointer' }}
                    onClick={() => navigate(`/user/orders/${order.id}`)}
                  >
                    {order.goodsTitle}
                  </Typography>

                  <Typography color="primary" sx={{ fontWeight: 'bold' }}>
                    ${order.amount}
                  </Typography>

                  <Typography variant="body2" color="text.secondary">
                    Seller: {order.sellerName}
                  </Typography>

                  <Typography variant="body2" color="text.secondary">
                    Order No: {order.orderNo}
                  </Typography>

                  <Typography variant="body2" color="text.secondary">
                    Created: {formatDateTime(order.createdAt)}
                  </Typography>
                  <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                    {order.status === 'WAIT_SELLER_CONFIRM' && (
                        <Button
                        size="small"
                        color="error"
                        variant="outlined"
                        onClick={() => cancelMutation.mutate(order.id)}
                        >
                        Cancel
                        </Button>
                    )}

                    {order.status === 'WAIT_RECEIVE' && (
                        <Button
                        size="small"
                        variant="contained"
                        onClick={() => buyerReceiveMutation.mutate(order.id)}
                        >
                        Confirm Receipt
                        </Button>
                    )}

                    {(order.status === 'FINISHED' || order.status === 'CANCELLED') && (
                        <Button
                        size="small"
                        color="error"
                        variant="outlined"
                        disabled={deleteMutation.isPending}
                        onClick={() => handleDeleteOrderRecord(order)}
                        >
                        Delete Record
                        </Button>
                    )}
                    </Stack>
                </Box>

                <Chip label={order.status} color={getOrderStatusColor(order.status)} />
              </Stack>
            </Paper>
          ))}

          {filteredOrders.length === 0 && (
            <Typography color="text.secondary">
              No orders found.
            </Typography>
          )}
        </Stack>
      )}
    </Stack>
    {confirmDialog}
    </>
  )
}