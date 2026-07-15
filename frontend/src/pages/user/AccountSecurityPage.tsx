import {
  Alert,
  Button,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import {
  changeMyPassword,
  type ChangePasswordFormData,
} from '../../api/userApi'
import { getErrorMessage } from '../../api/result'

const defaultPasswordForm: ChangePasswordFormData = {
  currentPassword: '',
  newPassword: '',
}

export default function AccountSecurityPage() {
  const [passwordForm, setPasswordForm] =
    useState<ChangePasswordFormData>(defaultPasswordForm)
  const [successMessage, setSuccessMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  const passwordMutation = useMutation({
    mutationFn: changeMyPassword,
    onSuccess: () => {
      setSuccessMessage('Password changed successfully.')
      setErrorMessage('')
      setPasswordForm(defaultPasswordForm)
    },
    onError: (error) => {
      setSuccessMessage('')
      setErrorMessage(getErrorMessage(error))
    },
  })

  const handleChangePassword = () => {
    setSuccessMessage('')
    setErrorMessage('')

    passwordMutation.mutate({
      currentPassword: passwordForm.currentPassword,
      newPassword: passwordForm.newPassword,
    })
  }

  return (
    <Stack spacing={3}>
      <Typography variant="h4" sx={{fontWeight: "bold"}}>
        Account Security
      </Typography>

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
        <Stack spacing={3}>
          <Typography variant="h6" sx={{fontWeight: "bold"}}>
            Change Password
          </Typography>

          <TextField
            label="Current Password"
            type="password"
            value={passwordForm.currentPassword}
            onChange={(event) =>
              setPasswordForm((prev) => ({
                ...prev,
                currentPassword: event.target.value,
              }))
            }
          />

          <TextField
            label="New Password"
            type="password"
            value={passwordForm.newPassword}
            onChange={(event) =>
              setPasswordForm((prev) => ({
                ...prev,
                newPassword: event.target.value,
              }))
            }
          />

          <Button
            variant="contained"
            color="warning"
            onClick={handleChangePassword}
            disabled={
              passwordMutation.isPending ||
              !passwordForm.currentPassword ||
              !passwordForm.newPassword
            }
          >
            {passwordMutation.isPending ? 'Changing...' : 'Change Password'}
          </Button>
        </Stack>
      </Paper>
    </Stack>
  )
}