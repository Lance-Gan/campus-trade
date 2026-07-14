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
  createCategory,
  disableCategory,
  getAdminCategories,
  updateCategory,
  type AdminCategory,
  type CategoryFormData,
  type CategoryStatus,
} from '../../api/adminCategoryApi'
import { getErrorMessage } from '../../api/result'
import { formatDateTime } from '../../utils/format'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'

const defaultForm: CategoryFormData = {
  name: '',
  sortOrder: 0,
  status: 'ACTIVE',
}

export default function AdminCategoryPage() {
  const queryClient = useQueryClient()

  const [open, setOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState<AdminCategory | null>(null)
  const [formData, setFormData] = useState<CategoryFormData>(defaultForm)
  const [errorMessage, setErrorMessage] = useState('')
  const {confirm,confirmDialog,} = useConfirmDialog()

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminCategories'],
    queryFn: getAdminCategories,
  })

  const categories = data ?? []

  const createMutation = useMutation({
    mutationFn: createCategory,
    onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['adminCategories'] })
        queryClient.invalidateQueries({ queryKey: ['categories'] })
        closeDialog()
    },
    onError: (error) => {
        setErrorMessage(getErrorMessage(error))
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: CategoryFormData }) =>
        updateCategory(id, data),
    onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['adminCategories'] })
        queryClient.invalidateQueries({ queryKey: ['categories'] })
        closeDialog()
    },
    onError: (error) => {
        setErrorMessage(getErrorMessage(error))
    },
  })

  const disableMutation = useMutation({
    mutationFn: disableCategory,
    onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['adminCategories'] })
        queryClient.invalidateQueries({ queryKey: ['categories'] })
    },
    onError: (error) => {
        setErrorMessage(getErrorMessage(error))
    },
  })

  const openCreateDialog = () => {
    setEditingCategory(null)
    setFormData(defaultForm)
    setErrorMessage('')
    setOpen(true)
  }

  const openEditDialog = (category: AdminCategory) => {
    setEditingCategory(category)
    setFormData({
      name: category.name,
      sortOrder: category.sortOrder,
      status: category.status,
    })
    setErrorMessage('')
    setOpen(true)
  }

  const closeDialog = () => {
    setOpen(false)
    setEditingCategory(null)
    setFormData(defaultForm)
    setErrorMessage('')
  }

  const handleSubmit = () => {
    setErrorMessage('')

    if (!formData.name.trim()) {
      setErrorMessage('Category name is required.')
      return
    }

    if (formData.sortOrder < 0) {
      setErrorMessage('Sort order must be greater than or equal to 0.')
      return
    }

    const payload: CategoryFormData = {
      name: formData.name.trim(),
      sortOrder: Number(formData.sortOrder),
      status: formData.status,
    }

    if (editingCategory) {
      updateMutation.mutate({
        id: editingCategory.id,
        data: payload,
      })
      return
    }

    createMutation.mutate(payload)
  }

  const handleDisable = (category: AdminCategory,) => {
  confirm({
    title: 'Disable category',
    message:
      `Disable category "${category.name}"? ` +
      'It will no longer appear to users.',
    confirmText: 'Disable',
    color: 'warning',
    onConfirm: () => {disableMutation.mutate(category.id)},
  })
}

  return (
    <>
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
          Category Management
        </Typography>

        <Typography color="text.secondary">
          Manage goods categories used by the marketplace.
        </Typography>
      </Box>

      <Paper sx={{ p: 3 }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 'bold' }}>
            Categories
          </Typography>

          <Button variant="contained" onClick={openCreateDialog}>
            New Category
          </Button>
        </Stack>

        {isLoading && <Typography>Loading categories...</Typography>}

        {error && <Alert severity="error">Failed to load categories.</Alert>}

        {!isLoading && !error && (
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>ID</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>Sort Order</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Created At</TableCell>
                <TableCell>Updated At</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>

            <TableBody>
              {categories.map((category) => (
                <TableRow key={category.id}>
                  <TableCell>{category.id}</TableCell>
                  <TableCell>{category.name}</TableCell>
                  <TableCell>{category.sortOrder}</TableCell>
                  <TableCell>{category.status}</TableCell>
                  <TableCell>{formatDateTime(category.createdAt)}</TableCell>
                  <TableCell>{formatDateTime(category.updatedAt)}</TableCell>
                  <TableCell align="right">
                    <Button size="small" onClick={() => openEditDialog(category)}>
                      Edit
                    </Button>

                    <Button
                      size="small"
                      color="error"
                      disabled={category.status === 'DISABLED'}
                      onClick={() => handleDisable(category)}
                    >
                      Disable
                    </Button>
                  </TableCell>
                </TableRow>
              ))}

              {categories.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7}>
                    <Typography color="text.secondary">No categories found.</Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </Paper>

      <Dialog open={open} onClose={closeDialog} fullWidth maxWidth="sm">
        <DialogTitle>
          {editingCategory ? 'Edit Category' : 'New Category'}
        </DialogTitle>

        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {errorMessage && <Alert severity="error">{errorMessage}</Alert>}

            <TextField
              label="Name"
              fullWidth
              value={formData.name}
              onChange={(event) =>
                setFormData((prev) => ({
                  ...prev,
                  name: event.target.value,
                }))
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
                  status: event.target.value as CategoryStatus,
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
            {editingCategory ? 'Save Changes' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
    {confirmDialog}
    </>
  )
}