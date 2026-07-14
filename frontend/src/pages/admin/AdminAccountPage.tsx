import {
  Alert,
  Avatar,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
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
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createAdminAccount,
  getAdminAccounts,
  updateAdminAccountStatus,
  type AdminAccount,
  type AdminAccountFormData,
} from '../../api/adminAccountApi'
import { getErrorMessage } from '../../api/result'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'
import { formatDateTime } from '../../utils/format'

const defaultForm: AdminAccountFormData = {
  username: '',
  password: '',
  nickname: '',
}

export default function AdminAccountPage() {
  const queryClient = useQueryClient()
  const { confirm, confirmDialog } = useConfirmDialog()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [formData, setFormData] = useState<AdminAccountFormData>(defaultForm)
  const [errorMessage, setErrorMessage] = useState('')

  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['adminAccounts'],
    queryFn: getAdminAccounts,
  })

  const accounts = data ?? []

  const closeDialog = () => {
    setDialogOpen(false)
    setFormData(defaultForm)
    setErrorMessage('')
  }

  const createMutation = useMutation({
    mutationFn: createAdminAccount,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminAccounts'] })
      closeDialog()
    },
    onError: (error) => {
      setErrorMessage(getErrorMessage(error))
    },
  })

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'ACTIVE' | 'DISABLED' }) =>
      updateAdminAccountStatus(id, status),
    onSuccess: () => {
      setErrorMessage('')
      queryClient.invalidateQueries({ queryKey: ['adminAccounts'] })
    },
    onError: (error) => {
      setErrorMessage(getErrorMessage(error))
    },
  })

  const handleCreate = () => {
    setErrorMessage('')

    createMutation.mutate({
      username: formData.username.trim(),
      password: formData.password,
      nickname: formData.nickname.trim(),
    })
  }

  const handleToggleStatus = (account: AdminAccount) => {
    const nextStatus = account.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'

    confirm({
      title: nextStatus === 'ACTIVE' ? 'Enable admin' : 'Disable admin',
      message: `Change "${account.username}" status to ${nextStatus}?`,
      confirmText: nextStatus === 'ACTIVE' ? 'Enable' : 'Disable',
      color: nextStatus === 'ACTIVE' ? 'success' : 'warning',
      onConfirm: () => {
        statusMutation.mutate({
          id: account.id,
          status: nextStatus,
        })
      },
    })
  }

  if (isLoading) {
    return <Typography>Loading admin accounts...</Typography>
  }

  if (error) {
    return <Alert severity="error">Failed to load admin accounts.</Alert>
  }

  return (
    <>
      <Stack spacing={3}>
        <Stack direction="row" sx={{justifyContent: "space-between", alignItems: "center"}}>
          <Typography variant="h4" sx={{fontWeight: "bold"}}>
            Admin Accounts
          </Typography>

          <Button variant="contained" onClick={() => setDialogOpen(true)}>
            New Admin
          </Button>
        </Stack>

        {errorMessage && (
          <Alert severity="error">
            {errorMessage}
          </Alert>
        )}

        <Paper>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Admin</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Created</TableCell>
                <TableCell>Updated</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>

            <TableBody>
              {accounts.map((account) => (
                <TableRow key={account.id} hover>
                  <TableCell>
                    <Stack direction="row" spacing={1.5} sx={{alignItems: "center"}}>
                      <Avatar src={account.avatar}>
                        {account.username.slice(0, 1).toUpperCase()}
                      </Avatar>

                      <Stack>
                        <Typography sx={{fontWeight: "bold"}}>
                          {account.username}
                        </Typography>

                        <Typography variant="body2" color="text.secondary">
                          {account.nickname || '-'}
                        </Typography>
                      </Stack>
                    </Stack>
                  </TableCell>

                  <TableCell>
                    <Chip
                      label={account.status}
                      size="small"
                      color={account.status === 'ACTIVE' ? 'success' : 'default'}
                    />
                  </TableCell>

                  <TableCell>{formatDateTime(account.createdAt)}</TableCell>

                  <TableCell>{formatDateTime(account.updatedAt)}</TableCell>

                  <TableCell align="right">
                    <Button
                      size="small"
                      color={account.status === 'ACTIVE' ? 'warning' : 'success'}
                      onClick={() => handleToggleStatus(account)}
                    >
                      {account.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}

              {accounts.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5}>
                    <Typography color="text.secondary">
                      No admin accounts found.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Paper>
      </Stack>

      <Dialog open={dialogOpen} onClose={closeDialog} maxWidth="sm" fullWidth>
        <DialogTitle>New Admin</DialogTitle>

        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              label="Username"
              value={formData.username}
              onChange={(event) =>
                setFormData((prev) => ({
                  ...prev,
                  username: event.target.value,
                }))
              }
            />

            <TextField
              label="Password"
              type="password"
              value={formData.password}
              onChange={(event) =>
                setFormData((prev) => ({
                  ...prev,
                  password: event.target.value,
                }))
              }
            />

            <TextField
              label="Nickname"
              value={formData.nickname}
              onChange={(event) =>
                setFormData((prev) => ({
                  ...prev,
                  nickname: event.target.value,
                }))
              }
            />
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button onClick={closeDialog}>
            Cancel
          </Button>

          <Button
            variant="contained"
            onClick={handleCreate}
            disabled={
              createMutation.isPending ||
              !formData.username.trim() ||
              !formData.password
            }
          >
            {createMutation.isPending ? 'Creating...' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>

      {confirmDialog}
    </>
  )
}