import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  List,
  ListItemButton,
  ListItemText,
  Pagination,
  Paper,
  Stack,
  Switch,
  Typography,
} from '@mui/material'
import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  archiveNotification,
  getNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  markNotificationAsUnread,
  type NotificationItem,
  type NotificationSeverity,
} from '../../api/notificationApi'
import { getErrorMessage } from '../../api/result'
import { formatDateTime } from '../../utils/format'

function getSeverityColor(
  severity: NotificationSeverity
): 'info' | 'success' | 'warning' | 'error' {
  return severity.toLowerCase() as
    | 'info'
    | 'success'
    | 'warning'
    | 'error'
}

export default function InboxPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [page, setPage] = useState(0)
  const [unreadOnly, setUnreadOnly] =
    useState(false)
  const [errorMessage, setErrorMessage] =
    useState('')

  const notificationsQuery = useQuery({
    queryKey: [
      'notifications',
      page,
      unreadOnly,
    ],
    queryFn: () =>
      getNotifications(
        page,
        20,
        unreadOnly
      ),
  })

  const refresh = () => {
    void queryClient.invalidateQueries({
      queryKey: ['notifications'],
    })

    void queryClient.invalidateQueries({
      queryKey: ['notificationUnreadCount'],
    })
  }

  const readMutation = useMutation({
    mutationFn: markNotificationAsRead,
    onSuccess: refresh,
    onError: (error) =>
      setErrorMessage(getErrorMessage(error)),
  })

  const unreadMutation = useMutation({
    mutationFn: markNotificationAsUnread,
    onSuccess: refresh,
    onError: (error) =>
      setErrorMessage(getErrorMessage(error)),
  })

  const readAllMutation = useMutation({
    mutationFn: markAllNotificationsAsRead,
    onSuccess: refresh,
    onError: (error) =>
      setErrorMessage(getErrorMessage(error)),
  })

  const archiveMutation = useMutation({
    mutationFn: archiveNotification,
    onSuccess: refresh,
    onError: (error) =>
      setErrorMessage(getErrorMessage(error)),
  })

  const openNotification = (
    notification: NotificationItem
  ) => {
    if (!notification.read) {
      readMutation.mutate(notification.id)
    }

    if (notification.actionUrl) {
      navigate(notification.actionUrl)
    }
  }

  const pageData = notificationsQuery.data
  const notifications =
    pageData?.content ?? []

  return (
    <Stack spacing={3}>
      <Stack
          direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{
                alignItems: {
                xs: 'stretch',
                sm: 'center',
                },
                justifyContent: 'space-between',
            }}
      >
        <Box>
          <Typography
            sx={{variant: "h4",
            fontWeight: "bold"}}
          >
            Inbox
          </Typography>

          <Typography color="text.secondary">
            Platform notifications and messages
          </Typography>
        </Box>

        <Button
          variant="outlined"
          disabled={readAllMutation.isPending}
          onClick={() =>
            readAllMutation.mutate()
          }
        >
          Mark All as Read
        </Button>
      </Stack>

      {errorMessage && (
        <Alert severity="error">
          {errorMessage}
        </Alert>
      )}

      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack
            direction="row"
            spacing={1}
            sx={{
                alignItems: 'center',
            }}
        >
          <Switch
            checked={unreadOnly}
            onChange={(event) => {
              setUnreadOnly(event.target.checked)
              setPage(0)
            }}
          />

          <Typography>
            Unread only
          </Typography>
        </Stack>
      </Paper>

      <Paper sx={{ overflow: 'hidden' }}>
        {notificationsQuery.isLoading ? (
          <Typography sx={{ p: 3 }}>
            Loading notifications...
          </Typography>
        ) : notifications.length === 0 ? (
          <Typography
            color="text.secondary"
            sx={{ p: 3 }}
          >
            No notifications found.
          </Typography>
        ) : (
          <List disablePadding>
            {notifications.map(
              (notification, index) => (
                <Box key={notification.id}>
                  <ListItemButton
                    selected={!notification.read}
                    onClick={() =>
                      openNotification(notification)
                    }
                    sx={{
                      py: 2,
                      px: 3,
                      alignItems: 'flex-start',
                    }}
                  >
                    <ListItemText
                      primary={
                        <Stack
                          direction={{ xs: 'column', sm: 'row' }}
                            spacing={1}
                            sx={{
                                alignItems: {
                                xs: 'flex-start',
                                sm: 'center',
                                },
                            }}
                        >
                          <Typography
                            sx={{
                                fontWeight: 600,
                            }}
                            >
                            {notification.title}
                          </Typography>

                          <Chip
                            label={notification.type}
                            size="small"
                            color={getSeverityColor(
                              notification.severity
                            )}
                          />

                          {!notification.read && (
                            <Chip
                              label="Unread"
                              size="small"
                              color="primary"
                            />
                          )}
                        </Stack>
                      }
                      secondary={
                        <Stack spacing={1} sx={{ mt: 1 }}>
                          <Typography
                            component="span"
                            color="text.secondary"
                            sx={{
                              whiteSpace: 'pre-line',
                            }}
                          >
                            {notification.content}
                          </Typography>

                          <Typography
                            component="span"
                            variant="caption"
                            color="text.secondary"
                          >
                            {formatDateTime(
                              notification.createdAt
                            )}
                          </Typography>

                          <Stack
                            direction="row"
                            spacing={1}
                          >
                            <Button
                              size="small"
                              onClick={(event) => {
                                event.stopPropagation()

                                if (notification.read) {
                                  unreadMutation.mutate(
                                    notification.id
                                  )
                                } else {
                                  readMutation.mutate(
                                    notification.id
                                  )
                                }
                              }}
                            >
                              {notification.read
                                ? 'Mark Unread'
                                : 'Mark Read'}
                            </Button>

                            <Button
                              size="small"
                              color="error"
                              onClick={(event) => {
                                event.stopPropagation()
                                archiveMutation.mutate(
                                  notification.id
                                )
                              }}
                            >
                              Archive
                            </Button>
                          </Stack>
                        </Stack>
                      }
                    />
                  </ListItemButton>

                  {index <
                    notifications.length - 1 && (
                    <Divider />
                  )}
                </Box>
              )
            )}
          </List>
        )}
      </Paper>

      {(pageData?.totalPages ?? 0) > 1 && (
        <Pagination
          page={(pageData?.number ?? 0) + 1}
          count={pageData?.totalPages ?? 0}
          onChange={(_, nextPage) =>
            setPage(nextPage - 1)
          }
        />
      )}
    </Stack>
  )
}