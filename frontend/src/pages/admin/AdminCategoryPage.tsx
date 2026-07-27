import {
  Alert,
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
  createCategory,
  disableCategory,
  getAdminCategories,
  updateCategory,
  type AdminCategory,
  type CategoryFormData,
  type CategoryStatus,
} from '../../api/adminCategoryApi'
import { getErrorMessage } from '../../api/result'
import AdminFilterPanel from '../../components/admin/AdminFilterPanel'
import AdminPageHeader from '../../components/admin/AdminPageHeader'
import AdminTableCard from '../../components/admin/AdminTableCard'
import SearchBar, { type SearchOption } from '../../components/SearchBar'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'
import { formatDateTime } from '../../utils/format'

type CategorySearchField = 'NAME'
type CategoryStatusFilter = 'ALL' | CategoryStatus

const categorySearchOptions: SearchOption<CategorySearchField>[] = [
  { label: 'Name', value: 'NAME' },
]

const defaultForm: CategoryFormData = {
  name: '',
  sortOrder: 0,
  status: 'ACTIVE',
}

export default function AdminCategoryPage() {
  const queryClient = useQueryClient()
  const { confirm, confirmDialog } = useConfirmDialog()
  const [open, setOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState<AdminCategory | null>(null)
  const [formData, setFormData] = useState<CategoryFormData>(defaultForm)
  const [errorMessage, setErrorMessage] = useState('')
  const [searchField, setSearchField] = useState<CategorySearchField>('NAME')
  const [keyword, setKeyword] = useState('')
  const [status, setStatus] = useState<CategoryStatusFilter>('ALL')

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminCategories'],
    queryFn: getAdminCategories,
  })

  const categories = useMemo(() => data ?? [], [data])
  const filteredCategories = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase()
    return categories.filter(
      (category) =>
        (!normalizedKeyword || category.name.toLowerCase().includes(normalizedKeyword)) &&
        (status === 'ALL' || category.status === status),
    )
  }, [categories, keyword, status])

  const createMutation = useMutation({
    mutationFn: createCategory,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adminCategories'] })
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
      closeDialog()
    },
    onError: (mutationError) => setErrorMessage(getErrorMessage(mutationError)),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data: payload }: { id: number; data: CategoryFormData }) =>
      updateCategory(id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adminCategories'] })
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
      closeDialog()
    },
    onError: (mutationError) => setErrorMessage(getErrorMessage(mutationError)),
  })

  const disableMutation = useMutation({
    mutationFn: disableCategory,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adminCategories'] })
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
    },
    onError: (mutationError) => setErrorMessage(getErrorMessage(mutationError)),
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
      updateMutation.mutate({ id: editingCategory.id, data: payload })
      return
    }
    createMutation.mutate(payload)
  }

  const handleDisable = (category: AdminCategory) => {
    confirm({
      title: 'Disable category',
      message: `Disable category "${category.name}"? It will no longer appear to users.`,
      confirmText: 'Disable',
      color: 'warning',
      onConfirm: () => disableMutation.mutate(category.id),
    })
  }

  return (
    <>
      <Stack spacing={3}>
        <AdminPageHeader
          title="Category Management"
          description="Create and manage goods categories."
          action={
            <Button variant="contained" onClick={openCreateDialog}>
              Add Category
            </Button>
          }
        />

        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        {error && <Alert severity="error">Failed to load categories.</Alert>}

        <AdminFilterPanel
          resultCount={filteredCategories.length}
          totalCount={categories.length}
        >
          <SearchBar
            field={searchField}
            keyword={keyword}
            options={categorySearchOptions}
            placeholder="Enter category name"
            onFieldChange={setSearchField}
            onKeywordChange={setKeyword}
            onReset={() => {
              setSearchField('NAME')
              setKeyword('')
              setStatus('ALL')
            }}
          >
            <TextField
              select
              size="small"
              label="Status"
              value={status}
              onChange={(event) => setStatus(event.target.value as CategoryStatusFilter)}
              sx={{ width: { xs: '100%', sm: 220 } }}
            >
              <MenuItem value="ALL">All Statuses</MenuItem>
              <MenuItem value="ACTIVE">ACTIVE</MenuItem>
              <MenuItem value="DISABLED">DISABLED</MenuItem>
            </TextField>
          </SearchBar>
        </AdminFilterPanel>

        {isLoading ? (
          <Typography>Loading categories...</Typography>
        ) : (
          <AdminTableCard>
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
                {filteredCategories.map((category) => (
                  <TableRow key={category.id} hover>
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
                {filteredCategories.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7}>
                      <Typography color="text.secondary">No categories found.</Typography>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </AdminTableCard>
        )}
      </Stack>

      <Dialog open={open} onClose={closeDialog} fullWidth maxWidth="sm">
        <DialogTitle>{editingCategory ? 'Edit Category' : 'New Category'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
            <TextField
              label="Name"
              fullWidth
              value={formData.name}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, name: event.target.value }))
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
          <Button onClick={closeDialog}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleSubmit}
            disabled={createMutation.isPending || updateMutation.isPending}
          >
            {editingCategory ? 'Save Changes' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>
      {confirmDialog}
    </>
  )
}
