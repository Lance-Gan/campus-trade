import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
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
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createBanner,
  disableBanner,
  getAdminBanners,
  updateBanner,
  type BannerFormData,
} from '../../api/adminBannerApi'
import type { Banner, BannerStatus } from '../../api/bannerApi'
import { getErrorMessage } from '../../api/result'
import AdminFilterPanel from '../../components/admin/AdminFilterPanel'
import AdminPageHeader from '../../components/admin/AdminPageHeader'
import AdminTableCard from '../../components/admin/AdminTableCard'
import SearchBar, { type SearchOption } from '../../components/SearchBar'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'
import { formatDateTime } from '../../utils/format'

type BannerSearchField = 'TITLE' | 'LINK'
type BannerStatusFilter = 'ALL' | BannerStatus

const bannerSearchOptions: SearchOption<BannerSearchField>[] = [
  { label: 'Title', value: 'TITLE' },
  { label: 'Link', value: 'LINK' },
]

const defaultForm: BannerFormData = {
  title: '',
  imageUrl: '',
  linkUrl: '',
  sortOrder: 0,
  status: 'ACTIVE',
}

export default function AdminBannerPage() {
  const queryClient = useQueryClient()
  const { confirm, confirmDialog } = useConfirmDialog()
  const [open, setOpen] = useState(false)
  const [editingBanner, setEditingBanner] = useState<Banner | null>(null)
  const [formData, setFormData] = useState<BannerFormData>(defaultForm)
  const [errorMessage, setErrorMessage] = useState('')
  const [searchField, setSearchField] = useState<BannerSearchField>('TITLE')
  const [keyword, setKeyword] = useState('')
  const [status, setStatus] = useState<BannerStatusFilter>('ALL')

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminBanners'],
    queryFn: getAdminBanners,
  })

  const banners = useMemo(() => data ?? [], [data])
  const filteredBanners = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase()
    return banners.filter((banner) => {
      const value = searchField === 'TITLE' ? banner.title || '' : banner.linkUrl || ''
      return (
        (!normalizedKeyword || value.toLowerCase().includes(normalizedKeyword)) &&
        (status === 'ALL' || banner.status === status)
      )
    })
  }, [banners, keyword, searchField, status])

  const createMutation = useMutation({
    mutationFn: createBanner,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adminBanners'] })
      void queryClient.invalidateQueries({ queryKey: ['banners'] })
      closeDialog()
    },
    onError: (mutationError) => setErrorMessage(getErrorMessage(mutationError)),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data: payload }: { id: number; data: BannerFormData }) =>
      updateBanner(id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adminBanners'] })
      void queryClient.invalidateQueries({ queryKey: ['banners'] })
      closeDialog()
    },
    onError: (mutationError) => setErrorMessage(getErrorMessage(mutationError)),
  })

  const disableMutation = useMutation({
    mutationFn: disableBanner,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adminBanners'] })
      void queryClient.invalidateQueries({ queryKey: ['banners'] })
    },
    onError: (mutationError) => setErrorMessage(getErrorMessage(mutationError)),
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
      onConfirm: () => disableMutation.mutate(banner.id),
    })
  }

  return (
    <>
      <Stack spacing={3}>
        <AdminPageHeader
          title="Banner Management"
          description="Create and manage homepage banners."
          action={
            <Button variant="contained" onClick={openCreateDialog}>
              Add Banner
            </Button>
          }
        />

        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        {error && <Alert severity="error">Failed to load banners.</Alert>}

        <AdminFilterPanel resultCount={filteredBanners.length} totalCount={banners.length}>
          <SearchBar
            field={searchField}
            keyword={keyword}
            options={bannerSearchOptions}
            placeholder="Enter banner keyword"
            onFieldChange={setSearchField}
            onKeywordChange={setKeyword}
            onReset={() => {
              setSearchField('TITLE')
              setKeyword('')
              setStatus('ALL')
            }}
          >
            <TextField
              select
              size="small"
              label="Status"
              value={status}
              onChange={(event) => setStatus(event.target.value as BannerStatusFilter)}
              sx={{ width: { xs: '100%', sm: 220 } }}
            >
              <MenuItem value="ALL">All Statuses</MenuItem>
              <MenuItem value="ACTIVE">ACTIVE</MenuItem>
              <MenuItem value="DISABLED">DISABLED</MenuItem>
            </TextField>
          </SearchBar>
        </AdminFilterPanel>

        {isLoading ? (
          <Typography>Loading banners...</Typography>
        ) : (
          <AdminTableCard>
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
                {filteredBanners.map((banner) => (
                  <TableRow key={banner.id} hover>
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
                          border: '1px solid',
                          borderColor: 'divider',
                        }}
                      />
                    </TableCell>
                    <TableCell>{banner.title || '-'}</TableCell>
                    <TableCell>{banner.sortOrder}</TableCell>
                    <TableCell>{banner.status}</TableCell>
                    <TableCell>{formatDateTime(banner.updatedAt)}</TableCell>
                    <TableCell align="right">
                      <Button size="small" onClick={() => openEditDialog(banner)}>Edit</Button>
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
                {filteredBanners.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7}>
                      <Typography color="text.secondary">No banners found.</Typography>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </AdminTableCard>
        )}
      </Stack>

      <Dialog open={open} onClose={closeDialog} fullWidth maxWidth="md">
        <DialogTitle>{editingBanner ? 'Edit Banner' : 'New Banner'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
            <TextField
              label="Title"
              fullWidth
              value={formData.title}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, title: event.target.value }))
              }
            />
            <TextField
              label="Image URL"
              fullWidth
              value={formData.imageUrl}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, imageUrl: event.target.value }))
              }
              helperText="Example: https://placehold.co/1200x300?text=CampusTrade"
            />
            <TextField
              label="Link URL"
              fullWidth
              value={formData.linkUrl}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, linkUrl: event.target.value }))
              }
            />
            <TextField
              label="Sort Order"
              type="number"
              fullWidth
              value={formData.sortOrder}
              helperText="Lower numbers appear first. Same values are ordered by ID."
              onChange={(event) =>
                setFormData((previous) => ({
                  ...previous,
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
                setFormData((previous) => ({
                  ...previous,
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
          <Button onClick={closeDialog}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleSubmit}
            disabled={createMutation.isPending || updateMutation.isPending}
          >
            {editingBanner ? 'Save Changes' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>
      {confirmDialog}
    </>
  )
}
