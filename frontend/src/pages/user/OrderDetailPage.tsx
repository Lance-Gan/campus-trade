import {
  Alert,
  Box,
  Chip,
  Paper,
  Stack,
  Button,
  Typography,
} from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useParams, useNavigate } from 'react-router-dom'
import {
  buyerReceiveOrder,
  cancelOrder,
  getOrderDetail,
  sellerConfirmOrder,
  sellerDeliverOrder,
} from '../../api/orderApi'
import { getErrorMessage } from '../../api/result'
import BackButton from '../../components/BackButton'
import { getUser } from '../../utils/auth'
import { formatDateTime } from '../../utils/format'
import { deleteOrderRecord } from '../../api/orderApi'
import OrderActionPanel from '../../components/OrderActionPanel'
import { getOrderStatusColor } from '../../utils/orderStatus'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'

export default function OrderDetailPage() {
  const { id } = useParams()
  const orderId = Number(id)
  const user = getUser()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const {confirm,confirmDialog,} = useConfirmDialog() 

  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['orderDetail', orderId],
    queryFn: () => getOrderDetail(orderId),
    enabled: Number.isFinite(orderId),
  })

  const refreshOrders = () => {
    queryClient.invalidateQueries({ queryKey: ['orderDetail', orderId] })
    queryClient.invalidateQueries({ queryKey: ['buyOrders'] })
    queryClient.invalidateQueries({ queryKey: ['sellOrders'] })
    queryClient.invalidateQueries({ queryKey: ['myGoods'] })
    queryClient.invalidateQueries({ queryKey: ['goods'] })
  }


  const sellerConfirmMutation = useMutation({
    mutationFn: sellerConfirmOrder,
    onSuccess: refreshOrders,
  })

  const sellerDeliverMutation = useMutation({
    mutationFn: sellerDeliverOrder,
    onSuccess: refreshOrders,
  })

  const buyerReceiveMutation = useMutation({
    mutationFn: buyerReceiveOrder,
    onSuccess: refreshOrders,
  })

  const cancelMutation = useMutation({
    mutationFn: cancelOrder,
    onSuccess: refreshOrders,
  })

  const deleteMutation = useMutation({
    mutationFn: deleteOrderRecord,
    onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['buyOrders'] })
        queryClient.invalidateQueries({ queryKey: ['sellOrders'] })

        if (isBuyer) {
        navigate('/user/orders/buy')
        return
        }

        navigate('/user/orders/sell')
    },
  })

  const handleDeleteOrderRecord = () => {
    if (!data) {
    return
  }

  confirm({
    title: 'Delete order record',
    message:
      `Delete order record ` +
      `"${data.orderNo}" from your list? ` +
      'This does not physically delete the order.',
    confirmText: 'Delete',
    color: 'error',
    onConfirm: () => { deleteMutation.mutate(data.id) },
  })
}

  if (isLoading) {
    return <Typography>Loading order detail...</Typography>
  }

  if (error || !data) {
    return <Alert severity="error">Failed to load order detail.</Alert>
  }

  const isBuyer = user?.userId === data.buyerId
  const isSeller = user?.userId === data.sellerId

  const actionError =
    sellerConfirmMutation.error ||
    sellerDeliverMutation.error ||
    buyerReceiveMutation.error ||
    cancelMutation.error ||
    deleteMutation.error

 

  return (
    <>
    <Stack spacing={3}>
      <BackButton fallbackPath="/user/orders/buy" />

      <Paper sx={{ p: 4 }}>
        <Stack direction="row" sx={{justifyContent: "space-between", alignItems: "center"}}>
          <Box>
            <Typography variant="h4" sx={{ fontWeight: 'bold' }} gutterBottom>
              Order Detail
            </Typography>

            <Typography color="text.secondary">
              Order No: {data.orderNo}
            </Typography>
          </Box>

          <Chip label={data.status} color={getOrderStatusColor(data.status)} />
        </Stack>
      </Paper>

      {actionError && (
        <Alert severity="error">
          {getErrorMessage(actionError)}
        </Alert>
      )}

      <Paper sx={{ p: 3 }}>
        <Stack direction="row" spacing={2}>
          <Box
            component="img"
            src={data.goodsImage || 'https://placehold.co/160x120?text=No+Image'}
            alt={data.goodsTitle}
            sx={{
              width: 160,
              height: 120,
              objectFit: 'cover',
              borderRadius: 2,
            }}
          />

          <Box sx={{ flexGrow: 1 }}>
            <Typography variant="h6" sx={{ fontWeight: 'bold' }}>
              {data.goodsTitle}
            </Typography>

            <Typography color="primary" sx={{ fontWeight: 'bold' }}>
              ${data.amount}
            </Typography>

            <Typography color="text.secondary">
              Buyer: {data.buyerName}
            </Typography>

            <Typography color="text.secondary">
              Seller: {data.sellerName}
            </Typography>
          </Box>
        </Stack>
      </Paper>

      <Paper sx={{ p: 3 }}>
        <Stack spacing={3}>
            <Stack spacing={1}>
            <Typography variant="h6" sx={{ fontWeight: 'bold' }}>
                Receiver
            </Typography>

            <Typography>
                {data.receiverName} · {data.receiverPhone}
            </Typography>

            <Typography color="text.secondary">
                {data.receiverAddress}
            </Typography>
            </Stack>

            <Button
                variant="outlined"
                onClick={() => {
                    const targetUserId = isBuyer ? data.sellerId : data.buyerId
                    navigate(`/chat?targetUserId=${targetUserId}&goodsId=${data.goodsId}`)
                }}
                >
                {isBuyer ? 'Contact Seller' : 'Contact Buyer'}
            </Button>

            <OrderActionPanel
                order={data}
                isBuyer={isBuyer}
                isSeller={isSeller}
                isPending={
                    sellerConfirmMutation.isPending ||
                    sellerDeliverMutation.isPending ||
                    buyerReceiveMutation.isPending ||
                    cancelMutation.isPending ||
                    deleteMutation.isPending
                }
                onSellerConfirm={() => sellerConfirmMutation.mutate(data.id)}
                onSellerDeliver={() => sellerDeliverMutation.mutate(data.id)}
                onBuyerReceive={() => buyerReceiveMutation.mutate(data.id)}
                onCancel={() => cancelMutation.mutate(data.id)}
                onDeleteRecord={() => handleDeleteOrderRecord}
            />
        </Stack>
      </Paper>

      <Paper sx={{ p: 3 }}>
        <Stack spacing={1}>
          <Typography variant="h6" sx={{ fontWeight: 'bold' }}>
            Timeline
          </Typography>

          <Typography color="text.secondary">
            Created: {formatDateTime(data.createdAt)}
          </Typography>

          <Typography color="text.secondary">
            Updated: {formatDateTime(data.updatedAt)}
          </Typography>
        </Stack>
      </Paper>
    </Stack>
    {confirmDialog}
    </>
  )
}