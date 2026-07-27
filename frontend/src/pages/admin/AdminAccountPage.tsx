import {
  Alert,
  Avatar,
  Button,
  Chip,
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
  createAdminAccount,
  getAdminAccounts,
  updateAdminAccountStatus,
  type AdminAccount,
  type AdminAccountFormData,
} from '../../api/adminAccountApi'
import { getErrorMessage } from '../../api/result'
import AdminFilterPanel from '../../components/admin/AdminFilterPanel'
import AdminPageHeader from '../../components/admin/AdminPageHeader'
import AdminTableCard from '../../components/admin/AdminTableCard'
import SearchBar, { type SearchOption } from '../../components/SearchBar'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'
import { formatDateTime } from '../../utils/format'

type AdminAccountSearchField = 'USERNAME' | 'NICKNAME'
type AdminAccountStatusFilter = 'ALL' | 'ACTIVE' | 'DISABLED'

const adminAccountSearchOptions: SearchOption<AdminAccountSearchField>[] = [
  { label: 'Username', value: 'USERNAME' },
  { label: 'Nickname', value: 'NICKNAME' },
]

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
  const [searchField, setSearchField] = useState<AdminAccountSearchField>('USERNAME')
  const [keyword, setKeyword] = useState('')
  const [status, setStatus] = useState<AdminAccountStatusFilter>('ALL')

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminAccounts'],
    queryFn: getAdminAccounts,
  })

  const accounts = useMemo(() => data ?? [], [data])

  const filteredAccounts = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase()

    return accounts.filter((account) => {
      const matchesStatus = status === 'ALL' || account.status === status
      const searchableValue =
        searchField === 'USERNAME' ? account.username : account.nickname || ''
      const matchesKeyword =
        !normalizedKeyword || searchableValue.toLowerCase().includes(normalizedKeyword)

      return matchesStatus && matchesKeyword
    })
  }, [accounts, keyword, searchField, status])

  const closeDialog = () => {
    setDialogOpen(false)
    setFormData(defaultForm)
    setErrorMessage('')
  }

  const createMutation = useMutation({
    mutationFn: createAdminAccount,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adminAccounts'] })
      closeDialog()
    },
    onError: (mutationError) => {
      setErrorMessage(getErrorMessage(mutationError))
    },
  })

  const statusMutation = useMutation({
    mutationFn: ({ id, status: nextStatus }: { id: number; status: 'ACTIVE' | 'DISABLED' }) =>
      updateAdminAccountStatus(id, nextStatus),
    onSuccess: () => {
      setErrorMessage('')
      void queryClient.invalidateQueries({ queryKey: ['adminAccounts'] })
    },
    onError: (mutationError) => {
      setErrorMessage(getErrorMessage(mutationError))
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
      onConfirm: () => statusMutation.mutate({ id: account.id, status: nextStatus }),
    })
  }

  return (
    <>
      <Stack spacing={3}>
        <AdminPageHeader
          title="Admin Management"
          description="Create and manage administrator accounts."
          action={
            <Button variant="contained" onClick={() => setDialogOpen(true)}>
              Add Admin
            </Button>
          }
        />

        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        {error && <Alert severity="error">Failed to load admin accounts.</Alert>}

        <AdminFilterPanel
          resultCount={filteredAccounts.length}
          totalCount={accounts.length}
        >
          <SearchBar
            field={searchField}
            keyword={keyword}
            options={adminAccountSearchOptions}
            placeholder="Enter admin keyword"
            onFieldChange={setSearchField}
            onKeywordChange={setKeyword}
            onReset={() => {
              setSearchField('USERNAME')
              setKeyword('')
              setStatus('ALL')
            }}
          >
            <TextField
              select
              size="small"
              label="Status"
              value={status}
              onChange={(event) =>
                setStatus(event.target.value as AdminAccountStatusFilter)
              }
              sx={{ width: { xs: '100%', sm: 220 } }}
            >
              <MenuItem value="ALL">All Statuses</MenuItem>
              <MenuItem value="ACTIVE">ACTIVE</MenuItem>
              <MenuItem value="DISABLED">DISABLED</MenuItem>
            </TextField>
          </SearchBar>
        </AdminFilterPanel>

        {isLoading ? (
          <Typography>Loading admin accounts...</Typography>
        ) : (
          <AdminTableCard>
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
                {filteredAccounts.map((account) => (
                  <TableRow key={account.id} hover>
                    <TableCell>
                      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                        <Avatar src={account.avatar}>
                          {account.username.slice(0, 1).toUpperCase()}
                        </Avatar>
                        <Stack>
                          <Typography sx={{ fontWeight: 'bold' }}>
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
                {filteredAccounts.length === 0 && (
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
          </AdminTableCard>
        )}
      </Stack>

      <Dialog open={dialogOpen} onClose={closeDialog} maxWidth="sm" fullWidth>
        <DialogTitle>New Admin</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              label="Username"
              value={formData.username}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, username: event.target.value }))
              }
            />
            <TextField
              label="Password"
              type="password"
              value={formData.password}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, password: event.target.value }))
              }
            />
            <TextField
              label="Nickname"
              value={formData.nickname}
              onChange={(event) =>
                setFormData((previous) => ({ ...previous, nickname: event.target.value }))
              }
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDialog}>Cancel</Button>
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
