import {
  Alert,
  Avatar,
  Button,
  Chip,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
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
import SearchBar from '../../components/SearchBar'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'
import { formatDateTime } from '../../utils/format'
import {
  adminUserSearchOptions,
  matchesAdminUser,
  type AdminUserSearchField,
} from '../../utils/adminUserSearch'

export default function AdminUserPage() {
  const queryClient = useQueryClient()
  const { confirm, confirmDialog } = useConfirmDialog()
  const [field, setField] = useState<AdminUserSearchField>('ALL')
  const [keyword, setKeyword] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['adminUsers'],
    queryFn: getAdminUsers,
  })

 const filteredUsers = useMemo(() => {
  const users = data ?? []

  return users.filter((user) =>
    matchesAdminUser(user, field, keyword),
  )
}, [data, field, keyword])

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'ACTIVE' | 'DISABLED' }) =>
      updateAdminUserStatus(id, status),
    onSuccess: () => {
      setErrorMessage('')
      queryClient.invalidateQueries({ queryKey: ['adminUsers'] })
    },
    onError: (error) => {
      setErrorMessage(getErrorMessage(error))
    },
  })

  const handleToggleStatus = (user: AdminUser) => {
    const nextStatus = user.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'

    confirm({
      title: nextStatus === 'ACTIVE' ? 'Enable user' : 'Disable user',
      message: `Change "${user.username}" status to ${nextStatus}?`,
      confirmText: nextStatus === 'ACTIVE' ? 'Enable' : 'Disable',
      color: nextStatus === 'ACTIVE' ? 'success' : 'warning',
      onConfirm: () => {
        statusMutation.mutate({
          id: user.id,
          status: nextStatus,
        })
      },
    })
  }

  if (isLoading) {
    return <Typography>Loading users...</Typography>
  }

  if (error) {
    return <Alert severity="error">Failed to load users.</Alert>
  }

  return (
    <>
      <Stack spacing={3}>
        <Typography variant="h4" sx={{fontWeight: "bold"}}>
          Users
        </Typography>

        {errorMessage && (
          <Alert severity="error">
            {errorMessage}
          </Alert>
        )}

        <SearchBar
          field={field}
          keyword={keyword}
          options={adminUserSearchOptions}
          onFieldChange={setField}
          onKeywordChange={setKeyword}
          onReset={() => {
            setField('ALL')
            setKeyword('')
          }}
        />

        <Paper>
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
                    <Stack direction="row" spacing={1.5} sx={{alignItems: "center"}}>
                      <Avatar src={user.avatar}>
                        {user.username.slice(0, 1).toUpperCase()}
                      </Avatar>

                      <Stack>
                        <Typography sx={{fontWeight: "bold"}}>
                          {user.username}
                        </Typography>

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
                    <Typography color="text.secondary">
                      No users found.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Paper>
      </Stack>

      {confirmDialog}
    </>
  )
}