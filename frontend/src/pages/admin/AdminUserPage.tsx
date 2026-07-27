import {
  Alert,
  Avatar,
  Button,
  Chip,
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
  getAdminUsers,
  updateAdminUserStatus,
  type AdminUser,
} from '../../api/adminUserApi'
import { getErrorMessage } from '../../api/result'
import AdminFilterPanel from '../../components/admin/AdminFilterPanel'
import AdminPageHeader from '../../components/admin/AdminPageHeader'
import AdminTableCard from '../../components/admin/AdminTableCard'
import SearchBar from '../../components/SearchBar'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'
import { formatDateTime } from '../../utils/format'
import {
  adminUserSearchOptions,
  matchesAdminUser,
  type AdminUserSearchField,
} from '../../utils/adminUserSearch'

type UserStatusFilter = 'ALL' | 'ACTIVE' | 'DISABLED'

export default function AdminUserPage() {
  const queryClient = useQueryClient()
  const { confirm, confirmDialog } = useConfirmDialog()
  const [field, setField] = useState<AdminUserSearchField>('ALL')
  const [keyword, setKeyword] = useState('')
  const [status, setStatus] = useState<UserStatusFilter>('ALL')
  const [errorMessage, setErrorMessage] = useState('')

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminUsers'],
    queryFn: getAdminUsers,
  })

  const users = useMemo(() => data ?? [], [data])

  const filteredUsers = useMemo(() => {
    return users.filter(
      (user) =>
        matchesAdminUser(user, field, keyword) &&
        (status === 'ALL' || user.status === status),
    )
  }, [field, keyword, status, users])

  const statusMutation = useMutation({
    mutationFn: ({ id, status: nextStatus }: { id: number; status: 'ACTIVE' | 'DISABLED' }) =>
      updateAdminUserStatus(id, nextStatus),
    onSuccess: () => {
      setErrorMessage('')
      void queryClient.invalidateQueries({ queryKey: ['adminUsers'] })
    },
    onError: (mutationError) => setErrorMessage(getErrorMessage(mutationError)),
  })

  const handleToggleStatus = (user: AdminUser) => {
    const nextStatus = user.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'

    confirm({
      title: nextStatus === 'ACTIVE' ? 'Enable user' : 'Disable user',
      message: `Change "${user.username}" status to ${nextStatus}?`,
      confirmText: nextStatus === 'ACTIVE' ? 'Enable' : 'Disable',
      color: nextStatus === 'ACTIVE' ? 'success' : 'warning',
      onConfirm: () => statusMutation.mutate({ id: user.id, status: nextStatus }),
    })
  }

  return (
    <>
      <Stack spacing={3}>
        <AdminPageHeader
          title="User Management"
          description="Search, review, enable, and disable platform users."
        />

        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        {error && <Alert severity="error">Failed to load users.</Alert>}

        <AdminFilterPanel resultCount={filteredUsers.length} totalCount={users.length}>
          <SearchBar
            field={field}
            keyword={keyword}
            options={adminUserSearchOptions}
            placeholder="Enter user keyword"
            onFieldChange={setField}
            onKeywordChange={setKeyword}
            onReset={() => {
              setField('ALL')
              setKeyword('')
              setStatus('ALL')
            }}
          >
            <TextField
              select
              size="small"
              label="Status"
              value={status}
              onChange={(event) => setStatus(event.target.value as UserStatusFilter)}
              sx={{ width: { xs: '100%', sm: 220 } }}
            >
              <MenuItem value="ALL">All Statuses</MenuItem>
              <MenuItem value="ACTIVE">ACTIVE</MenuItem>
              <MenuItem value="DISABLED">DISABLED</MenuItem>
            </TextField>
          </SearchBar>
        </AdminFilterPanel>

        {isLoading ? (
          <Typography>Loading users...</Typography>
        ) : (
          <AdminTableCard>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>User</TableCell>
                  <TableCell>Phone</TableCell>
                  <TableCell>Email</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Created</TableCell>
                  <TableCell>Updated</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredUsers.map((user) => (
                  <TableRow key={user.id} hover>
                    <TableCell>
                      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                        <Avatar src={user.avatar}>
                          {user.username.slice(0, 1).toUpperCase()}
                        </Avatar>
                        <Stack>
                          <Typography sx={{ fontWeight: 'bold' }}>{user.username}</Typography>
                          <Typography variant="body2" color="text.secondary">
                            {user.nickname || '-'}
                          </Typography>
                        </Stack>
                      </Stack>
                    </TableCell>
                    <TableCell>{user.phone || '-'}</TableCell>
                    <TableCell>{user.email || '-'}</TableCell>
                    <TableCell>
                      <Chip
                        label={user.status}
                        size="small"
                        color={user.status === 'ACTIVE' ? 'success' : 'default'}
                      />
                    </TableCell>
                    <TableCell>{formatDateTime(user.createdAt)}</TableCell>
                    <TableCell>{formatDateTime(user.updatedAt)}</TableCell>
                    <TableCell align="right">
                      <Button
                        size="small"
                        color={user.status === 'ACTIVE' ? 'warning' : 'success'}
                        onClick={() => handleToggleStatus(user)}
                      >
                        {user.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {filteredUsers.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7}>
                      <Typography color="text.secondary">No users found.</Typography>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </AdminTableCard>
        )}
      </Stack>
      {confirmDialog}
    </>
  )
}
