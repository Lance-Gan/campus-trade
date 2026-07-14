import {
  Alert,
  Box,
  Button,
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
} from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import {
  createBanner,
  disableBanner,
  getAdminBanners,
  updateBanner,
  type BannerFormData,
} from '../../api/adminBannerApi'
import type { Banner, BannerStatus } from '../../api/bannerApi'
import { getErrorMessage } from '../../api/result'
import { formatDateTime } from '../../utils/format'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'

const defaultForm: BannerFormData = {
  title: '',
  imageUrl: '',
  linkUrl: '',
  sortOrder: 0,
  status: 'ACTIVE',
}

export default function AdminBannerPage() {
  const queryClient = useQueryClient()

  const [open, setOpen] = useState(false)
  const [editingBanner, setEditingBanner] = useState<Banner | null>(null)
  const [formData, setFormData] = useState<BannerFormData>(defaultForm)
  const [errorMessage, setErrorMessage] = useState('')
  const { confirm, confirmDialog } = useConfirmDialog()

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminBanners'],
    queryFn: getAdminBanners,
  })

  const banners = data ?? []

  const createMutation = useMutation({
    mutationFn: createBanner,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminBanners'] })
      queryClient.invalidateQueries({ queryKey: ['banners'] })
      closeDialog()
    },
    onError: (error) => {
      setErrorMessage(getErrorMessage(error))
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: BannerFormData }) =>
      updateBanner(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminBanners'] })
      queryClient.invalidateQueries({ queryKey: ['banners'] })
      closeDialog()
    },
    onError: (error) => {
      setErrorMessage(getErrorMessage(error))
    },
  })

  const disableMutation = useMutation({
    mutationFn: disableBanner,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminBanners'] })
      queryClient.invalidateQueries({ queryKey: ['banners'] })
    },
    onError: (error) => {
      setErrorMessage(getErrorMessage(error))
    },
  })

  const openCreateDialog = () => {
    setEditingBanner(null)
    setFormData(defaultForm)
    setErrorMessage('')
    setOpen(true)
  }

  const openEditDialog = (banner: Banner) => {
    setEditingBanner(banner)
    setFormData({
      title: banner.title || '',
      imageUrl: banner.imageUrl,
      linkUrl: banner.linkUrl || '',
      sortOrder: banner.sortOrder,
      status: banner.status,
    })
    setErrorMessage('')
    setOpen(true)
  }

  const closeDialog = () => {
    setOpen(false)
    setEditingBanner(null)
    setFormData(defaultForm)
    setErrorMessage('')
  }

  const handleSubmit = () => {
    setErrorMessage('')

    if (!formData.imageUrl.trim()) {
      setErrorMessage('Image URL is required.')
      return
    }

    if (formData.sortOrder < 0) {
      setErrorMessage('Sort order must be greater than or equal to 0.')
      return
    }

    const payload: BannerFormData = {
      title: formData.title.trim(),
      imageUrl: formData.imageUrl.trim(),
      linkUrl: formData.linkUrl.trim(),
      sortOrder: Number(formData.sortOrder),
      status: formData.status,
    }

    if (editingBanner) {
      updateMutation.mutate({ id: editingBanner.id, data: payload })
      return
    }

    createMutation.mutate(payload)
  }

  const handleDisable = (banner: Banner) => {
    confirm({
        title: 'Disable banner',
        message: `Disable banner "${banner.title || banner.id}"?`,
        confirmText: 'Disable',
        color: 'warning',
        onConfirm: () => {
        disableMutation.mutate(banner.id)
        },
    })
    }

  return (
    <>
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }}>
          Banner Management
        </Typography>

        <Typography color="text.secondary">
          Manage homepage banners. Image upload will be added later.
        </Typography>
      </Box>

      <Paper sx={{ p: 3 }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 'bold' }}>
            Banners
          </Typography>

          <Button variant="contained" onClick={openCreateDialog}>
            New Banner
          </Button>
        </Stack>

        {errorMessage && <Alert severity="error" sx={{ mb: 2 }}>{errorMessage}</Alert>}

        {isLoading && <Typography>Loading banners...</Typography>}

        {error && <Alert severity="error">Failed to load banners.</Alert>}

        {!isLoading && !error && (
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>ID</TableCell>
                <TableCell>Preview</TableCell>
                <TableCell>Title</TableCell>
                <TableCell>Sort Order</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Updated At</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>

            <TableBody>
              {banners.map((banner) => (
                <TableRow key={banner.id}>
                  <TableCell>{banner.id}</TableCell>
                  <TableCell>
                    <Box
                      component="img"
                      src={banner.imageUrl}
                      alt={banner.title || 'Banner'}
                      sx={{
                        width: 160,
                        height: 60,
                        objectFit: 'cover',
                        borderRadius: 1,
                        border: '1px solid #ddd',
                      }}
                    />
                  </TableCell>
                  <TableCell>{banner.title}</TableCell>
                  <TableCell>{banner.sortOrder}</TableCell>
                  <TableCell>{banner.status}</TableCell>
                  <TableCell>{formatDateTime(banner.updatedAt)}</TableCell>
                  <TableCell align="right">
                    <Button size="small" onClick={() => openEditDialog(banner)}>
                      Edit
                    </Button>

                    <Button
                      size="small"
                      color="error"
                      disabled={banner.status === 'DISABLED'}
                      onClick={() => handleDisable(banner)}
                    >
                      Disable
                    </Button>
                  </TableCell>
                </TableRow>
              ))}

              {banners.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7}>
                    <Typography color="text.secondary">No banners found.</Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </Paper>

      <Dialog open={open} onClose={closeDialog} fullWidth maxWidth="md">
        <DialogTitle>
          {editingBanner ? 'Edit Banner' : 'New Banner'}
        </DialogTitle>

        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {errorMessage && <Alert severity="error">{errorMessage}</Alert>}

            <TextField
              label="Title"
              fullWidth
              value={formData.title}
              onChange={(event) =>
                setFormData((prev) => ({ ...prev, title: event.target.value }))
              }
            />

            <TextField
              label="Image URL"
              fullWidth
              value={formData.imageUrl}
              onChange={(event) =>
                setFormData((prev) => ({ ...prev, imageUrl: event.target.value }))
              }
              helperText="Example: https://placehold.co/1200x300?text=CampusTrade"
            />

            <TextField
              label="Link URL"
              fullWidth
              value={formData.linkUrl}
              onChange={(event) =>
                setFormData((prev) => ({ ...prev, linkUrl: event.target.value }))
              }
            />

            <TextField
              label="Sort Order"
              type="number"
              fullWidth
              value={formData.sortOrder}
              helperText="Lower numbers appear first. Same values are ordered by ID."
              onChange={(event) =>
                setFormData((prev) => ({
                  ...prev,
                  sortOrder: Number(event.target.value),
                }))
              }
            />

            <TextField
              label="Status"
              select
              fullWidth
              value={formData.status}
              onChange={(event) =>
                setFormData((prev) => ({
                  ...prev,
                  status: event.target.value as BannerStatus,
                }))
              }
            >
              <MenuItem value="ACTIVE">ACTIVE</MenuItem>
              <MenuItem value="DISABLED">DISABLED</MenuItem>
            </TextField>
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button onClick={closeDialog}>
            Cancel
          </Button>

          <Button
            variant="contained"
            onClick={handleSubmit}
            disabled={createMutation.isPending || updateMutation.isPending}
          >
            {editingBanner ? 'Save Changes' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
    {confirmDialog}
    </>
  )
}