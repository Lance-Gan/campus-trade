import {
  Alert,
  Button,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import type { Order } from '../api/orderApi'

type OrderActionPanelProps = {
  order: Order
  isBuyer: boolean
  isSeller: boolean
  isPending: boolean
  onSellerConfirm: () => void
  onSellerDeliver: () => void
  onBuyerReceive: () => void
  onCancel: () => void
  onDeleteRecord?: () => void
}

export default function OrderActionPanel({
  order,
  isBuyer,
  isSeller,
  isPending,
  onSellerConfirm,
  onSellerDeliver,
  onBuyerReceive,
  onCancel,
  onDeleteRecord,
}: OrderActionPanelProps) {
  const canDeleteRecord =
    order.status === 'FINISHED' || order.status === 'CANCELLED'

  return (
    <Paper sx={{ p: 3 }}>
      <Stack spacing={2}>
        <Typography variant="h6" sx={{fontWeight: "bold"}}>
          Order Actions
        </Typography>

        {order.status === 'WAIT_SELLER_CONFIRM' && isSeller && (
          <Stack direction="row" spacing={2}>
            <Button
              variant="contained"
              disabled={isPending}
              onClick={onSellerConfirm}
            >
              Confirm Order
            </Button>

            <Button
              color="error"
              variant="outlined"
              disabled={isPending}
              onClick={onCancel}
            >
              Cancel Order
            </Button>
          </Stack>
        )}

        {order.status === 'WAIT_SELLER_CONFIRM' && isBuyer && (
          <Stack spacing={2}>
            <Alert severity="info">
              Waiting for seller confirmation.
            </Alert>

            <Button
              color="error"
              variant="outlined"
              disabled={isPending}
              onClick={onCancel}
            >
              Cancel Order
            </Button>
          </Stack>
        )}

        {order.status === 'WAIT_DELIVERY' && isSeller && (
          <Stack direction="row" spacing={2}>
            <Button
              variant="contained"
              disabled={isPending}
              onClick={onSellerDeliver}
            >
              Confirm Delivery
            </Button>

            <Button
              color="error"
              variant="outlined"
              disabled={isPending}
              onClick={onCancel}
            >
              Cancel Order
            </Button>
          </Stack>
        )}

        {order.status === 'WAIT_DELIVERY' && isBuyer && (
          <Alert severity="info">
            Waiting for seller delivery.
          </Alert>
        )}

        {order.status === 'WAIT_RECEIVE' && isBuyer && (
          <Button
            variant="contained"
            disabled={isPending}
            onClick={onBuyerReceive}
          >
            Confirm Receipt
          </Button>
        )}

        {order.status === 'WAIT_RECEIVE' && isSeller && (
          <Alert severity="info">
            Waiting for buyer receipt confirmation.
          </Alert>
        )}

        {order.status === 'FINISHED' && (
          <Alert severity="success">
            Order completed.
          </Alert>
        )}

        {order.status === 'CANCELLED' && (
          <Alert severity="error">
            Order cancelled.
          </Alert>
        )}

        {canDeleteRecord && onDeleteRecord && (
          <Button
            color="error"
            variant="outlined"
            disabled={isPending}
            onClick={onDeleteRecord}
          >
            Delete Record
          </Button>
        )}
      </Stack>
    </Paper>
  )
}