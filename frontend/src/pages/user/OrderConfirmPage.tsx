import {
  Alert,
  Box,
  Button,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { getMyAddresses } from '../../api/addressApi'
import { getGoodsDetail } from '../../api/goodsApi'
import { createOrder } from '../../api/orderApi'
import { getErrorMessage } from '../../api/result'
import BackButton from '../../components/BackButton'

export default function OrderConfirmPage() {
  const navigate = useNavigate()
  const { goodsId } = useParams()
  const id = Number(goodsId)

  const [addressId, setAddressId] = useState(0)

  const goodsQuery = useQuery({
    queryKey: ['goodsDetail', id],
    queryFn: () => getGoodsDetail(id),
    enabled: Number.isFinite(id),
  })

  const addressQuery = useQuery({
    queryKey: ['myAddresses'],
    queryFn: getMyAddresses,
  })

  const orderMutation = useMutation({
  mutationFn: createOrder,
  onSuccess: () => {
    navigate('/user/orders/buy')
  },
})

  const addresses = addressQuery.data ?? []

  const selectedAddressId = addressId || addresses.find((item) => item.defaultFlag)?.id || 0

  const submitOrder = () => {
    if (!selectedAddressId) {
      return
    }

    orderMutation.mutate({
      goodsId: id,
      addressId: selectedAddressId,
    })
  }

  if (goodsQuery.isLoading || addressQuery.isLoading) {
    return <Typography>Loading order confirmation...</Typography>
  }

  if (goodsQuery.error || !goodsQuery.data) {
    return <Alert severity="error">Failed to load goods.</Alert>
  }

  const goods = goodsQuery.data

  return (
    <Stack spacing={3}>
      <BackButton fallbackPath={`/goods/${id}`} />

      <Paper sx={{ p: 4 }}>
        <Typography variant="h4" sx={{ fontWeight: 'bold' }} gutterBottom>
          Confirm Order
        </Typography>

        <Typography color="text.secondary">
          Check goods and address before placing your order.
        </Typography>
      </Paper>

      {orderMutation.error && (
        <Alert severity="error">
          {getErrorMessage(orderMutation.error)}
        </Alert>
      )}

      <Paper sx={{ p: 3 }}>
        <Stack direction="row" spacing={2}>
          <Box
            component="img"
            src={goods.mainImage || 'https://placehold.co/160x120?text=No+Image'}
            alt={goods.title}
            sx={{
              width: 160,
              height: 120,
              objectFit: 'cover',
              borderRadius: 2,
            }}
          />

          <Box>
            <Typography variant="h6" sx={{ fontWeight: 'bold' }}>
              {goods.title}
            </Typography>

            <Typography color="primary" sx={{ fontWeight: 'bold' }}>
              ${goods.price}
            </Typography>

            <Typography color="text.secondary">
              Seller: {goods.sellerName}
            </Typography>
          </Box>
        </Stack>
      </Paper>

      <Paper sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Typography variant="h6" sx={{ fontWeight: 'bold' }}>
            Delivery Address
          </Typography>

          {addresses.length === 0 && (
            <Alert severity="warning">
              Please add an address before placing an order.
            </Alert>
          )}

          {addresses.length > 0 && (
            <TextField
              select
              label="Address"
              fullWidth
              value={selectedAddressId}
              onChange={(event) => setAddressId(Number(event.target.value))}
            >
              {addresses.map((address) => (
                <MenuItem key={address.id} value={address.id}>
                  {address.fullName} · {address.addressLine1}, {address.suburb.toUpperCase()} {address.state.toUpperCase()} {address.postcode}
                </MenuItem>
              ))}
            </TextField>
          )}

          <Stack direction="row" spacing={2}>
            <Button variant="outlined" onClick={() => navigate('/user/addresses')}>
              Manage Addresses
            </Button>

            <Button
              variant="contained"
              disabled={!selectedAddressId || orderMutation.isPending}
              onClick={submitOrder}
            >
              Place Order
            </Button>
          </Stack>
        </Stack>
      </Paper>
    </Stack>
  )
}