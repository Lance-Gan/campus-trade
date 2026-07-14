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
  createNotice,
  disableNotice,
  getAdminNotices,
  updateNotice,
  type NoticeFormData,
} from '../../api/adminNoticeApi'
import { getErrorMessage } from '../../api/result'
import type { Notice, NoticeStatus } from '../../api/noticeApi'
import { formatDateTime } from '../../utils/format'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'

const defaultForm: NoticeFormData = {
  title: '',
  content: '',
  status: 'ACTIVE',
}

export default function AdminNoticePage() {
  const queryClient = useQueryClient()

  const [open, setOpen] = useState(false)
  const [editingNotice, setEditingNotice] = useState<Notice | null>(null)
  const [formData, setFormData] = useState<NoticeFormData>(defaultForm)
  const [errorMessage, setErrorMessage] = useState('')
  const {confirm,confirmDialog,} = useConfirmDialog()

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminNotices'],
    queryFn: getAdminNotices,
  })

  const notices = data ?? []

  const createMutation = useMutation({
    mutationFn: createNotice,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminNotices'] })
      queryClient.invalidateQueries({ queryKey: ['notices'] })
      closeDialog()
    },
    onError: (error) => {
      setErrorMessage(getErrorMessage(error))
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: NoticeFormData }) =>
      updateNotice(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminNotices'] })
      queryClient.invalidateQueries({ queryKey: ['notices'] })
      closeDialog()
    },
    onError: (error) => {
      setErrorMessage(getErrorMessage(error))
    },
  })

  const disableMutation = useMutation({
    mutationFn: disableNotice,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminNotices'] })
      queryClient.invalidateQueries({ queryKey: ['notices'] })
    },
    onError: (error) => {
      setErrorMessage(getErrorMessage(error))
    },
  })

  const openCreateDialog = () => {
    setEditingNotice(null)
    setFormData(defaultForm)
    setErrorMessage('')
    setOpen(true)
  }

  const openEditDialog = (notice: Notice) => {
    setEditingNotice(notice)
    setFormData({
      title: notice.title,
      content: notice.content || '',
      status: notice.status,
    })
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

  const handleDisable = ( notice: Notice,) => {
  confirm({
    title: 'Disable notice',
    message:
      `Disable notice "${notice.title}"? ` +
      'Users will no longer be able to view it.',
    confirmText: 'Disable',
    color: 'warning',
    onConfirm: () => { disableMutation.mutate(notice.id)},
  })
}

  return (
    <>
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
          Notice Management
        </Typography>

        <Typography color="text.secondary">
          Manage public announcements shown on the marketplace.
        </Typography>
      </Box>

      <Paper sx={{ p: 3 }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 'bold' }} gutterBottom>
            Notices
          </Typography>

          <Button variant="contained" onClick={openCreateDialog}>
            New Notice
          </Button>
        </Stack>

        {errorMessage && <Alert severity="error" sx={{ mb: 2 }}>{errorMessage}</Alert>}

        {isLoading && <Typography>Loading notices...</Typography>}

        {error && <Alert severity="error">Failed to load notices.</Alert>}

        {!isLoading && !error && (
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
              {notices.map((notice) => (
                <TableRow key={notice.id}>
                  <TableCell>{notice.id}</TableCell>
                  <TableCell>{notice.title}</TableCell>
                  <TableCell>{notice.status}</TableCell>
                  <TableCell>{formatDateTime(notice.createdAt)}</TableCell>
                  <TableCell>{formatDateTime(notice.updatedAt)}</TableCell>
                  <TableCell align="right">
                    <Button size="small" onClick={() => openEditDialog(notice)}>
                      Edit
                    </Button>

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

              {notices.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6}>
                    <Typography color="text.secondary">No notices found.</Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </Paper>

      <Dialog open={open} onClose={closeDialog} fullWidth maxWidth="md">
        <DialogTitle>
          {editingNotice ? 'Edit Notice' : 'New Notice'}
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
              label="Content"
              fullWidth
              multiline
              minRows={6}
              value={formData.content}
              onChange={(event) =>
                setFormData((prev) => ({ ...prev, content: event.target.value }))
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
          <Button onClick={closeDialog}>
            Cancel
          </Button>

          <Button
            variant="contained"
            onClick={handleSubmit}
            disabled={createMutation.isPending || updateMutation.isPending}
          >
            {editingNotice ? 'Save Changes' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
    {confirmDialog}
    </>
  )
}