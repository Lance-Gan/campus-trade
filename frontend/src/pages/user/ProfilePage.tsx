import {
  Alert,
  Avatar,
  Button,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import {
  useState,
  useRef,
} from 'react'
import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import {
  getMyProfile,
  updateMyAvatar,
  updateMyProfile,
  changeMyPassword,
  type ChangePasswordFormData,
  type UserProfileFormData,
} from '../../api/userApi'
import { uploadImage } from '../../api/fileApi'
import { getErrorMessage } from '../../api/result'
import ImagePreviewDialog from '../../components/ImagePreviewDialog'
import { formatDateTime } from '../../utils/format'
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera'
import LocationOnIcon from '@mui/icons-material/LocationOn'
import { useNavigate } from 'react-router-dom'

export default function ProfilePage() {
  const queryClient = useQueryClient()

  const [formData, setFormData] = useState<UserProfileFormData | null>(null)

  const [successMessage, setSuccessMessage] = useState('')

  const [errorMessage, setErrorMessage] = useState('')

  const [previewImageUrl, setPreviewImageUrl] = useState('')

  const avatarInputRef = useRef<HTMLInputElement | null>(null)

  const defaultPasswordForm: ChangePasswordFormData = {
    currentPassword: '',
    newPassword: '',
    }

  const [passwordForm, setPasswordForm] = useState<ChangePasswordFormData>(defaultPasswordForm)
  const navigate = useNavigate()

  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['myProfile'],
    queryFn: getMyProfile,
  })

  const currentFormData: UserProfileFormData =
    formData ?? {
      nickname: data?.nickname || '',
      phone: data?.phone || '',
      email: data?.email || '',
    }

  const updateMutation = useMutation({
    mutationFn: updateMyProfile,

    onSuccess: (updatedProfile) => {

      queryClient.setQueryData(
        ['myProfile'],
        updatedProfile,
      )

      setFormData(null)

      setSuccessMessage(
        'Profile updated successfully.',
      )
      setErrorMessage('')

      void queryClient.invalidateQueries({
        queryKey: ['myProfile'],
      })
    },

    onError: (error) => {
      setSuccessMessage('')
      setErrorMessage(
        getErrorMessage(error),
      )
    },
  })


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

  const avatarMutation = useMutation({
    mutationFn: async (file: File) => {
        const uploadedFile = await uploadImage(file, 'avatars')
        return updateMyAvatar(uploadedFile.url)
    },
    onSuccess: () => {
        setSuccessMessage('Avatar updated successfully.')
        setErrorMessage('')
        queryClient.invalidateQueries({ queryKey: ['myProfile'] })
    },
    onError: (error) => {
        setSuccessMessage('')
        setErrorMessage(getErrorMessage(error))
    },
    })

  const handleSelectAvatar = () => {
  avatarInputRef.current?.click()
}

const handleAvatarChange = (event: React.ChangeEvent<HTMLInputElement>) => {
  const file = event.target.files?.[0]

  event.target.value = ''

  if (!file) {
    return
  }

  avatarMutation.mutate(file)
}

  const handleSubmit = () => {
    setSuccessMessage('')
    setErrorMessage('')

    updateMutation.mutate({
      nickname:
        currentFormData.nickname.trim(),

      phone:
        currentFormData.phone.trim(),

      email:
        currentFormData.email.trim(),
    })
  }

  const handleChangePassword = () => {
    setSuccessMessage('')
    setErrorMessage('')

    passwordMutation.mutate({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
    })
    }

  if (isLoading) {
    return (
      <Typography>
        Loading profile...
      </Typography>
    )
  }

  if (error || !data) {
    return (
      <Alert severity="error">
        Failed to load profile.
      </Alert>
    )
  }

  return (
    <>
      <Stack spacing={3}>
        <Typography
          variant="h4"
          sx={{fontWeight: "bold"}}
        >
          Profile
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
            <Stack
                direction={{
                    xs: 'column',
                    sm: 'row',
                }}
                spacing={2}
                sx={{
                    alignItems: {
                    xs: 'flex-start',
                    sm: 'center',
                    },
                }}
            >
              <Stack direction="row" spacing={2} sx={{alignItems:"center"}}>
                <Avatar
                    src={data.avatar}
                    sx={{
                    width: 80,
                    height: 80,
                    }}
                >
                    {data.username.slice(0, 1).toUpperCase()}
                </Avatar>

                <Stack spacing={1}>
                    <Typography variant="h6" sx={{fontWeight: "bold"}}>
                    {data.username}
                    </Typography>

                    <Typography color="text.secondary">
                    Status: {data.status}
                    </Typography>

                    <Typography color="text.secondary">
                    Created: {formatDateTime(data.createdAt)}
                    </Typography>

                    <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={handleAvatarChange}
                    />

                    <Button
                    variant="outlined"
                    startIcon={<PhotoCameraIcon />}
                    onClick={handleSelectAvatar}
                    disabled={avatarMutation.isPending}
                    >
                    {avatarMutation.isPending ? 'Uploading...' : 'Change Avatar'}
                    </Button>
                    <Typography
                        variant="caption"
                        color="text.secondary"
                        >
                        JPG, PNG, WebP or GIF.
                        Maximum size: 5 MB.
                    </Typography>
                </Stack>
                </Stack>
            </Stack>

            <TextField
              label="Nickname"
              value={
                currentFormData.nickname
              }
              onChange={(event) => {
                setFormData({
                  ...currentFormData,
                  nickname:
                    event.target.value,
                })
              }}
            />

            <TextField
              label="Phone"
              value={
                currentFormData.phone
              }
              onChange={(event) => {
                setFormData({
                  ...currentFormData,
                  phone:
                    event.target.value,
                })
              }}
            />

            <TextField
              label="Email"
              type="email"
              value={
                currentFormData.email
              }
              onChange={(event) => {
                setFormData({
                  ...currentFormData,
                  email:
                    event.target.value,
                })
              }}
            />

            <Button
              variant="contained"
              onClick={handleSubmit}
              disabled={
                updateMutation.isPending ||
                avatarMutation.isPending
              }
            >
              {updateMutation.isPending
                ? 'Saving...'
                : 'Save Changes'}
            </Button>
          </Stack>
        </Paper>

        <Paper sx={{ p: 3 }}>
            <Stack spacing={2}>
                <Typography variant="h6" sx={{fontWeight: "bold"}}>
                Addresses
                </Typography>

                <Typography color="text.secondary">
                Manage delivery addresses for future orders.
                </Typography>

                <Button
                variant="outlined"
                startIcon={<LocationOnIcon />}
                onClick={() => navigate('/user/addresses')}
                >
                Manage Addresses
                </Button>
            </Stack>
            </Paper>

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

      <ImagePreviewDialog
        open={Boolean(
          previewImageUrl,
        )}
        imageUrl={
          previewImageUrl
        }
        alt="Profile avatar"
        onClose={() =>
          setPreviewImageUrl('')
        }
      />
    </>
  )
}