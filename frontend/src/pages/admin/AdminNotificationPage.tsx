import {
  Alert,
  Button,
  MenuItem,
  Paper,
  Stack,
  TextField,
} from '@mui/material'
import {
  useMutation,
  useQuery,
} from '@tanstack/react-query'
import { useState } from 'react'
import { getAdminUsers } from '../../api/adminUserApi'
import {
  sendAdminNotification,
  type AdminNotificationRequest,
  type NotificationSeverity,
} from '../../api/notificationApi'
import { getErrorMessage } from '../../api/result'
import AdminPageHeader from '../../components/admin/AdminPageHeader'

const defaultForm: AdminNotificationRequest = {
  userId: 0,
  title: '',
  content: '',
  severity: 'INFO',
  actionUrl: '',
}

export default function AdminNotificationPage() {
  const [formData, setFormData] =
    useState<AdminNotificationRequest>(
      defaultForm
    )

  const [successMessage, setSuccessMessage] =
    useState('')

  const [errorMessage, setErrorMessage] =
    useState('')

  const usersQuery = useQuery({
    queryKey: ['adminUsers'],
    queryFn: getAdminUsers,
  })

  const sendMutation = useMutation({
    mutationFn: sendAdminNotification,

    onSuccess: () => {
      setSuccessMessage(
        'Message sent successfully.'
      )
      setErrorMessage('')
      setFormData(defaultForm)
    },

    onError: (error) => {
      setSuccessMessage('')
      setErrorMessage(
        getErrorMessage(error)
      )
    },
  })

  const handleSend = () => {
    setSuccessMessage('')
    setErrorMessage('')

    if (!formData.userId) {
      setErrorMessage(
        'Please select a user.'
      )
      return
    }

    if (!formData.title.trim()) {
      setErrorMessage(
        'Title is required.'
      )
      return
    }

    if (!formData.content.trim()) {
      setErrorMessage(
        'Content is required.'
      )
      return
    }

    sendMutation.mutate({
      ...formData,
      title: formData.title.trim(),
      content: formData.content.trim(),
      actionUrl:
        formData.actionUrl.trim(),
    })
  }

  const users = usersQuery.data ?? []

  return (
    <Stack spacing={3}>
      <AdminPageHeader
        title="Notification Management"
        description="Send an in-site message to a platform user."
      />

      {successMessage && (
        <Alert severity="success">
          {successMessage}
        </Alert>
      )}

      {errorMessage && (
        <Alert severity="error">
          {errorMessage}
        </Alert>
      )}

      <Paper sx={{ p: 3 }}>
        <Stack spacing={2}>
          <TextField
            select
            label="User"
            value={formData.userId}
            onChange={(event) =>
              setFormData((previous) => ({
                ...previous,
                userId: Number(
                  event.target.value
                ),
              }))
            }
          >
            <MenuItem value={0}>
              Select a user
            </MenuItem>

            {users.map((user) => (
              <MenuItem
                key={user.id}
                value={user.id}
              >
                {user.nickname ||
                  user.username}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            label="Title"
            value={formData.title}
            onChange={(event) =>
              setFormData((previous) => ({
                ...previous,
                title: event.target.value,
              }))
            }
          />

          <TextField
            select
            label="Severity"
            value={formData.severity}
            onChange={(event) =>
              setFormData((previous) => ({
                ...previous,
                severity:
                  event.target
                    .value as NotificationSeverity,
              }))
            }
          >
            <MenuItem value="INFO">
              Info
            </MenuItem>

            <MenuItem value="SUCCESS">
              Success
            </MenuItem>

            <MenuItem value="WARNING">
              Warning
            </MenuItem>

            <MenuItem value="ERROR">
              Error
            </MenuItem>
          </TextField>

          <TextField
            label="Content"
            multiline
            minRows={6}
            value={formData.content}
            onChange={(event) =>
              setFormData((previous) => ({
                ...previous,
                content:
                  event.target.value,
              }))
            }
          />

          <TextField
            label="Action URL"
            value={formData.actionUrl}
            helperText="Use an internal path such as /user/orders/12."
            onChange={(event) =>
              setFormData((previous) => ({
                ...previous,
                actionUrl:
                  event.target.value,
              }))
            }
          />

          <Button
            variant="contained"
            disabled={
              sendMutation.isPending
            }
            onClick={handleSend}
            sx={{
              alignSelf: 'flex-start',
            }}
          >
            {sendMutation.isPending
              ? 'Sending...'
              : 'Send Message'}
          </Button>
        </Stack>
      </Paper>
    </Stack>
  )
}