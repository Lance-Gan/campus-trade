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
  createNotice,
  disableNotice,
  getAdminNotices,
  updateNotice,
  type NoticeFormData,
} from '../../api/adminNoticeApi'
import { getErrorMessage } from '../../api/result'
import type { Notice, NoticeStatus } from '../../api/noticeApi'
import AdminFilterPanel from '../../components/admin/AdminFilterPanel'
import AdminPageHeader from '../../components/admin/AdminPageHeader'
import AdminTableCard from '../../components/admin/AdminTableCard'
import SearchBar, { type SearchOption } from '../../components/SearchBar'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'
import { formatDateTime } from '../../utils/format'

type NoticeSearchField = 'TITLE' | 'CONTENT'
type NoticeStatusFilter = 'ALL' | NoticeStatus

const noticeSearchOptions: SearchOption<NoticeSearchField>[] = [
  { label: 'Title', value: 'TITLE' },
  { label: 'Content', value: 'CONTENT' },
]

const defaultForm: NoticeFormData = {
  title: '',
  content: '',
  status: 'ACTIVE',
}

export default function AdminNoticePage() {
  const queryClient = useQueryClient()
  const { confirm, confirmDialog } = useConfirmDialog()
  const [open, setOpen] = useState(false)
  const [editingNotice, setEditingNotice] = useState<Notice | null>(null)
  const [formData, setFormData] = useState<NoticeFormData>(defaultForm)
  const [errorMessage, setErrorMessage] = useState('')
  const [searchField, setSearchField] = useState<NoticeSearchField>('TITLE')
  const [keyword, setKeyword] = useState('')
  const [status, setStatus] = useState<NoticeStatusFilter>('ALL')

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminNotices'],
    queryFn: getAdminNotices,
  })

  const notices = useMemo(() => data ?? [], [data])
  const filteredNotices = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase()
    return notices.filter((notice) => {
      const value = searchField === 'TITLE' ? notice.title : notice.content || ''
      return (
        (!normalizedKeyword || value.toLowerCase().includes(normalizedKeyword)) &&
        (status === 'ALL' || notice.status === status)
      )
    })
  }, [keyword, notices, searchField, status])

  const createMutation = useMutation({
    mutationFn: createNotice,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adminNotices'] })
      void queryClient.invalidateQueries({ queryKey: ['notices'] })
      closeDialog()
    },
    onError: (mutationError) => setErrorMessage(getErrorMessage(mutationError)),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data: payload }: { id: number; data: NoticeFormData }) =>
      updateNotice(id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adminNotices'] })
      void queryClient.invalidateQueries({ queryKey: ['notices'] })
      closeDialog()
    },
    onError: (mutationError) => setErrorMessage(getErrorMessage(mutationError)),
  })

  const disableMutation = useMutation({
    mutationFn: disableNotice,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adminNotices'] })
      void queryClient.invalidateQueries({ queryKey: ['notices'] })
    },
    onError: (mutationError) => setErrorMessage(getErrorMessage(mutationError)),
  })

  const openCreateDialog = () => {
    setEditingNotice(null)
    setFormData(defaultForm)
    setErrorMessage('')
    setOpen(true)
  }

  const openEditDialog = (notice: Notice) => {
    setEditingNotice(notice)
    setFormData({ title: notice.title, content: notice.content || '', status: notice.status })
    setErrorMessage('')
    setOpen(true)
  }

  const closeDialog = () => {
    setOpen(false)
    setEditingNotice(null)
    setFormData(defaultForm)
    setErrorMessage('')
  }

  const handleSubmit = () => {
    setErrorMessage('')
    if (!formData.title.trim()) {
      setErrorMessage('Notice title is required.')
      return
    }

    const payload: NoticeFormData = {
      title: formData.title.trim(),
      content: formData.content,
      status: formData.status,
    }

    if (editingNotice) {
      updateMutation.mutate({ id: editingNotice.id, data: payload })
      return
    }
    createMutation.mutate(payload)
  }

  const handleDisable = (notice: Notice) => {
    confirm({
      title: 'Disable notice',
      message: `Disable notice "${notice.title}"? Users will no longer be able to view it.`,
      confirmText: 'Disable',
      color: 'warning',
      onConfirm: () => disableMutation.mutate(notice.id),
    })
  }

  return (
    <>
      <Stack spacing={3}>
        <AdminPageHeader
          title="Notice Management"
          description="Create and manage public marketplace announcements."
          action={
            <Button variant="contained" onClick={openCreateDialog}>
              Add Notice
            </Button>
          }
        />

        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        {error && <Alert severity="error">Failed to load notices.</Alert>}

        <AdminFilterPanel resultCount={filteredNotices.length} totalCount={notices.length}>
          <SearchBar
            field={searchField}
            keyword={keyword}
            options={noticeSearchOptions}
            placeholder="Enter notice keyword"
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
              onChange={(event) => setStatus(event.target.value as NoticeStatusFilter)}
              sx={{ width: { xs: '100%', sm: 220 } }}
            >
              <MenuItem value="ALL">All Statuses</MenuItem>
              <MenuItem value="ACTIVE">ACTIVE</MenuItem>
              <MenuItem value="DISABLED">DISABLED</MenuItem>
            </TextField>
          </SearchBar>
        </AdminFilterPanel>

        {isLoading ? (
          <Typography>Loading notices...</Typography>
        ) : (
          <AdminTableCard>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>ID</TableCell>
                  <TableCell>Title</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Created At</TableCell>
                  <TableCell>Updated At</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredNotices.map((notice) => (
                  <TableRow key={notice.id} hover>
                    <TableCell>{notice.id}</TableCell>
                    <TableCell>{notice.title}</TableCell>
                    <TableCell>{notice.status}</TableCell>
                    <TableCell>{formatDateTime(notice.createdAt)}</TableCell>
                    <TableCell>{formatDateTime(notice.updatedAt)}</TableCell>
                    <TableCell align="right">
                      <Button size="small" onClick={() => openEditDialog(notice)}>Edit</Button>
                      <Button
                        size="small"
                        color="error"
                        disabled={notice.status === 'DISABLED'}
                        onClick={() => handleDisable(notice)}
                      >
                        Disable
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {filteredNotices.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6}>
                      <Typography color="text.secondary">No notices found.</Typography>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </AdminTableCard>
        )}
      </Stack>

      <Dialog open={open} onClose={closeDialog} fullWidth maxWidth="md">
        <DialogTitle>{editingNotice ? 'Edit Notice' : 'New Notice'}</DialogTitle>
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
              label="Content"
              fullWidth
              multiline
              minRows={6}
              value={formData.content}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, content: event.target.value }))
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
                  status: event.target.value as NoticeStatus,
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
            {editingNotice ? 'Save Changes' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>
      {confirmDialog}
    </>
  )
}
