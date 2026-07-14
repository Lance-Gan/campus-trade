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
  type ChangeEvent,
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
  type UserProfileFormData,
} from '../../api/userApi'
import { uploadImage } from '../../api/fileApi'
import { getErrorMessage } from '../../api/result'
import ImagePreviewDialog from '../../components/ImagePreviewDialog'
import { formatDateTime } from '../../utils/format'

export default function ProfilePage() {
  const queryClient = useQueryClient()

  const [formData, setFormData] =
    useState<UserProfileFormData | null>(null)

  const [successMessage, setSuccessMessage] =
    useState('')

  const [errorMessage, setErrorMessage] =
    useState('')

  const [previewImageUrl, setPreviewImageUrl] =
    useState('')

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

  const uploadAvatarMutation = useMutation({
    mutationFn: async (file: File) => {
      const uploadedFile =
        await uploadImage(
          file,
          'avatar',
        )
      return updateMyAvatar({
        avatar: uploadedFile.url,
      })
    },

    onSuccess: (updatedProfile) => {
      queryClient.setQueryData(
        ['myProfile'],
        updatedProfile,
      )

      setSuccessMessage(
        'Avatar updated successfully.',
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

  const handleAvatarChange = (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file =
      event.target.files?.[0]

    event.target.value = ''

    if (!file) {
      return
    }

    setSuccessMessage('')
    setErrorMessage('')

    uploadAvatarMutation.mutate(file)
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
              <Avatar
                src={
                  data.avatar ||
                  undefined
                }
                sx={{
                  width: 72,
                  height: 72,
                  cursor: data.avatar
                    ? 'zoom-in'
                    : 'default',
                }}
                onClick={() => {
                  if (!data.avatar) {
                    return
                  }

                  setPreviewImageUrl(
                    data.avatar,
                  )
                }}
              >
                {data.username
                  .slice(0, 1)
                  .toUpperCase()}
              </Avatar>

              <Stack spacing={1}>
                <Typography
                  variant="h6"
                  sx={{fontWeight: "bold"}}
                >
                  {data.username}
                </Typography>

                <Typography
                  color="text.secondary"
                >
                  Status: {data.status}
                </Typography>

                <Typography
                  color="text.secondary"
                >
                  Created:{' '}
                  {formatDateTime(
                    data.createdAt,
                  )}
                </Typography>

                <Button
                  component="label"
                  variant="outlined"
                  size="small"
                  disabled={
                    uploadAvatarMutation
                      .isPending
                  }
                >
                  {uploadAvatarMutation
                    .isPending
                    ? 'Uploading...'
                    : 'Choose Avatar'}

                  <input
                    hidden
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={
                      handleAvatarChange
                    }
                  />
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
                uploadAvatarMutation.isPending
              }
            >
              {updateMutation.isPending
                ? 'Saving...'
                : 'Save Changes'}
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