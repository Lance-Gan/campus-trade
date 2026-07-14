import { zodResolver } from '@hookform/resolvers/zod'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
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
  IconButton,
  Menu,
} from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { getCategories } from '../../api/categoryApi'
import {
  deleteGoods,
  getMyGoods,
  offShelfGoods,
  relistGoods,
  updateGoods,
  type Goods,
  type GoodsFormData,
  type GoodsStatus,
} from '../../api/goodsApi'
import { getErrorMessage } from '../../api/result'
import { goodsSchema, type GoodsFormValues } from '../../schemas/goodsSchemas'
import { formatDateTime } from '../../utils/format'
import { useState } from 'react'
import MoreVertIcon from '@mui/icons-material/MoreVert'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'

const defaultValues: GoodsFormValues = {
  categoryId: 0,
  title: '',
  description: '',
  price: 0,
  mainImage: '',
}

function getStatusColor(
  status: GoodsStatus
): 'success' | 'warning' | 'error' | 'info' | 'default' {
  if (status === 'ON_SALE') {
    return 'success'
  }

  if (status === 'PENDING' || status === 'RESERVED') {
    return 'warning'
  }

  if (status === 'REJECTED' || status === 'ADMIN_REMOVED') {
    return 'error'
  }

  if (status === 'SOLD') {
    return 'info'
  }

  return 'default'
}

export default function MyGoodsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [open, setOpen] = useState(false)
  const [editingGoods, setEditingGoods] = useState<Goods | null>(null)
  const [menuAnchorEl, setMenuAnchorEl] = useState<null | HTMLElement>(null)
  const [selectedGoods, setSelectedGoods] = useState<Goods | null>(null)
  const {confirm,confirmDialog,} = useConfirmDialog()

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<GoodsFormValues>({
    resolver: zodResolver(goodsSchema),
    defaultValues,
  })

  const mainImage = useWatch({control, name: 'mainImage',})

  const {
    data: goodsList,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['myGoods'],
    queryFn: getMyGoods,
  })

  const { data: categoryResult } = useQuery({
    queryKey: ['categories'],
    queryFn: getCategories,
  })

  const categories = categoryResult?.data ?? []

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: GoodsFormData }) => updateGoods(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myGoods'] })
      queryClient.invalidateQueries({ queryKey: ['goods'] })
      queryClient.invalidateQueries({ queryKey: ['latestGoods'] })
      closeDialog()
    },
  })

  const offShelfMutation = useMutation({
    mutationFn: offShelfGoods,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myGoods'] })
      queryClient.invalidateQueries({ queryKey: ['goods'] })
      queryClient.invalidateQueries({ queryKey: ['latestGoods'] })
    },
  })

  const relistMutation = useMutation({
    mutationFn: relistGoods,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myGoods'] })
      queryClient.invalidateQueries({ queryKey: ['goods'] })
      queryClient.invalidateQueries({ queryKey: ['latestGoods'] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: deleteGoods,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myGoods'] })
      queryClient.invalidateQueries({ queryKey: ['goods'] })
      queryClient.invalidateQueries({ queryKey: ['latestGoods'] })
    },
  })

  const openActionMenu = (event: React.MouseEvent<HTMLElement>, goods: Goods) => {
    setMenuAnchorEl(event.currentTarget)
    setSelectedGoods(goods)
  }

  const closeActionMenu = () => {
    setMenuAnchorEl(null)
    setSelectedGoods(null)
  }

  const handleRelist = (goods: Goods) => {
    const confirmed = window.confirm(`Submit "${goods.title}" for review again?`)

    if (!confirmed) {
        return
    }

    relistMutation.mutate(goods.id)
    }

  const handleDelete = ( goods: Goods,) => {
  confirm({
    title: 'Delete goods',
    message:
      `Delete "${goods.title}" from My Goods? ` +
      'This will hide it from your goods list.',
    confirmText: 'Delete',
    color: 'error',
    onConfirm: () => {deleteMutation.mutate(goods.id)},
  })
}

  const openEditDialog = (goods: Goods) => {
    setEditingGoods(goods)
    reset({
      categoryId: goods.categoryId,
      title: goods.title,
      description: goods.description || '',
      price: goods.price,
      mainImage: goods.mainImage || '',
    })
    setOpen(true)
  }

  const closeDialog = () => {
    setOpen(false)
    setEditingGoods(null)
    reset(defaultValues)
  }

  const handleOffShelf = (goods: Goods) => {
    const confirmed = window.confirm(`Off-shelf "${goods.title}"?`)

    if (!confirmed) {
      return
    }

    offShelfMutation.mutate(goods.id)
  }

  const onSubmit = (values: GoodsFormValues) => {
    if (!editingGoods) {
      return
    }

    const payload: GoodsFormData = {
      categoryId: values.categoryId,
      title: values.title.trim(),
      description: values.description?.trim() || '',
      price: Number(values.price),
      mainImage: values.mainImage?.trim() || '',
    }

    updateMutation.mutate({
      id: editingGoods.id,
      data: payload,
    })
  }

  const goods = goodsList ?? []

  return (
    <>
    <Stack spacing={3}>
      <Paper sx={{ p: 4 }}>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
          My Goods
        </Typography>

        <Typography color="text.secondary">
          Manage the goods you have published.
        </Typography>
      </Paper>

      {(updateMutation.error || offShelfMutation.error || relistMutation.error || deleteMutation.error) && (
        <Alert severity="error">
            {getErrorMessage(
            updateMutation.error ||
                offShelfMutation.error ||
                relistMutation.error ||
                deleteMutation.error
            )}
        </Alert>
      )}

      <Paper sx={{ p: 3 }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 'bold' }}>
            Published Goods
          </Typography>

          <Button variant="contained" onClick={() => navigate('/publish')}>
            Publish New Goods
          </Button>
        </Stack>

        {isLoading && <Typography>Loading goods...</Typography>}

        {error && <Alert severity="error">Failed to load my goods.</Alert>}

        {!isLoading && !error && (
            <>
                <Table>
                <TableHead>
                    <TableRow>
                    <TableCell>Image</TableCell>
                    <TableCell sx={{ width: '25%' }}>Title</TableCell>
                    <TableCell>Price</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Stats</TableCell>
                    <TableCell>Updated At</TableCell>
                    <TableCell align="right">Actions</TableCell>
                    </TableRow>
                </TableHead>

                <TableBody>
                    {goods.map((item) => (
                    <TableRow key={item.id}>
                        <TableCell>
                        <Box
                            component="img"
                            src={item.mainImage || 'https://placehold.co/120x80?text=No+Image'}
                            alt={item.title}
                            onClick={() => navigate(`/user/goods/${item.id}`)}
                            sx={{
                                width: 96,
                                height: 64,
                                objectFit: 'cover',
                                borderRadius: 1,
                                cursor: 'pointer',
                          }}
                        />
                        </TableCell>

                        <TableCell>
                        <Typography
                            sx={{
                                fontWeight: 'bold',
                                cursor: 'pointer',
                                '&:hover': {
                                textDecoration: 'underline',
                                },
                            }}
                            noWrap
                            onClick={() => navigate(`/user/goods/${item.id}`)}
                        >
                            {item.title}
                        </Typography>

                        <Typography variant="body2" color="text.secondary">

                            {item.categoryName}
                        </Typography>
                        </TableCell>

                        <TableCell>${item.price}</TableCell>

                        <TableCell>
                        <Chip
                            label={item.status}
                            color={getStatusColor(item.status)}
                            size="small"
                        />
                        </TableCell>

                        <TableCell>
                        <Typography variant="body2">
                            Views: {item.viewCount}
                        </Typography>

                        <Typography variant="body2" color="text.secondary">
                            Collects: {item.collectCount}
                        </Typography>
                        </TableCell>

                        <TableCell>{formatDateTime(item.updatedAt)}</TableCell>

                        <TableCell align="right">
                        <IconButton onClick={(event) => openActionMenu(event, item)}>
                            <MoreVertIcon />
                        </IconButton>
                        </TableCell>

                    </TableRow>
                    ))}

                    {goods.length === 0 && (
                    <TableRow>
                        <TableCell colSpan={7}>
                        <Typography color="text.secondary">
                            No goods found.
                        </Typography>
                        </TableCell>
                    </TableRow>
                    )}
                </TableBody>
                </Table>

                <Menu
                  anchorEl={menuAnchorEl}
                  open={Boolean(menuAnchorEl)}
                  onClose={closeActionMenu}
                >

                  <MenuItem
                    disabled={
                    !selectedGoods ||
                    selectedGoods.status === 'SOLD' ||
                    selectedGoods.status === 'ADMIN_REMOVED'
                    }
                    onClick={() => {
                    if (selectedGoods) {
                        openEditDialog(selectedGoods)
                    }
                    closeActionMenu()
                    }}
                  >
                    Edit
                  </MenuItem>

                  <MenuItem
                    disabled={!selectedGoods || selectedGoods.status !== 'ON_SALE'}
                    onClick={() => {
                    if (selectedGoods) {
                        handleOffShelf(selectedGoods)
                    }
                    closeActionMenu()
                    }}
                  >
                    Off Shelf
                  </MenuItem>

                  <MenuItem
                    disabled={
                    !selectedGoods ||
                    (selectedGoods.status !== 'OFF_SHELF' && selectedGoods.status !== 'REJECTED')
                    }
                    onClick={() => {
                    if (selectedGoods) {
                        handleRelist(selectedGoods)
                    }
                    closeActionMenu()
                    }}
                  >
                    Relist
                  </MenuItem>

                  <MenuItem
                    disabled={!selectedGoods}
                    onClick={() => {
                        if (selectedGoods) {
                        handleDelete(selectedGoods)
                        }

                        closeActionMenu()
                    }}
                  >
                    Delete
                  </MenuItem>
                </Menu>
            </>
        )}
      </Paper>

      <Dialog open={open} onClose={closeDialog} fullWidth maxWidth="md">
        <Box component="form" onSubmit={handleSubmit(onSubmit)}>
          <DialogTitle>Edit Goods</DialogTitle>

          <DialogContent>
            <Stack spacing={3} sx={{ mt: 1 }}>
              {updateMutation.error && (
                <Alert severity="error">
                  {getErrorMessage(updateMutation.error)}
                </Alert>
              )}

              <Controller
                name="categoryId"
                control={control}
                render={({ field }) => (
                  <TextField
                    select
                    label="Category"
                    fullWidth
                    value={field.value}
                    error={Boolean(errors.categoryId)}
                    helperText={errors.categoryId?.message}
                    onChange={(event) => field.onChange(Number(event.target.value))}
                  >
                    <MenuItem value={0}>Select a category</MenuItem>

                    {categories.map((category) => (
                      <MenuItem key={category.id} value={category.id}>
                        {category.name}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />

              <TextField
                label="Title"
                fullWidth
                error={Boolean(errors.title)}
                helperText={errors.title?.message}
                {...register('title')}
              />

              <TextField
                label="Price"
                type="number"
                fullWidth
                slotProps={{htmlInput: { min: 0.01, step: 0.01,},}}
                error={Boolean(errors.price)}
                helperText={errors.price?.message}
                {...register('price', { valueAsNumber: true })}
              />

              <TextField
                label="Main Image URL"
                fullWidth
                error={Boolean(errors.mainImage)}
                helperText={errors.mainImage?.message}
                {...register('mainImage')}
              />

              {mainImage && (
                <Box
                  component="img"
                  src={mainImage}
                  alt="Goods preview"
                  sx={{
                    width: '100%',
                    maxWidth: 480,
                    height: 260,
                    objectFit: 'cover',
                    borderRadius: 2,
                    border: '1px solid #ddd',
                  }}
                />
              )}

              <TextField
                label="Description"
                fullWidth
                multiline
                minRows={6}
                error={Boolean(errors.description)}
                helperText={errors.description?.message}
                {...register('description')}
              />
            </Stack>
          </DialogContent>

          <DialogActions>
            <Button onClick={closeDialog}>
              Cancel
            </Button>

            <Button
              type="submit"
              variant="contained"
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Stack>
    {confirmDialog}
    </>
  )
}