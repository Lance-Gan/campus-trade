import { zodResolver } from '@hookform/resolvers/zod'
import {
  Alert,
  Box,
  Button,
  Container,
  Paper,
  TextField,
  Typography,
} from '@mui/material'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { registerUser } from '../../api/authApi'
import { registerSchema, type RegisterFormData } from '../../schemas/authSchemas'
import { saveLoginInfo } from '../../utils/auth'

export default function RegisterPage() {
  const navigate = useNavigate()
  const [errorMessage, setErrorMessage] = useState('')

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      username: '',
      password: '',
      nickname: '',
    },
  })

  const onSubmit = async (data: RegisterFormData) => {
    setErrorMessage('')

    try {
      const res = await registerUser(data)

      if (res.code !== 200) {
        setErrorMessage(res.message)
        return
      }

      saveLoginInfo(res.data)
      navigate('/')
    } catch {
      setErrorMessage('Registration failed. Please try again later.')
    }
  }

  return (
    <Container maxWidth="sm" sx={{ py: 8 }}>
      <Paper sx={{ p: 4 }}>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
          User Registration
        </Typography>

        <Typography color="text.secondary" sx={{ mb: 3 }}>
          After registering, you can post and purchase second-hand campus products.
        </Typography>

        {errorMessage && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {errorMessage}
          </Alert>
        )}

        <Box component="form" onSubmit={handleSubmit(onSubmit)}>
          <TextField
            label="Username"
            fullWidth
            margin="normal"
            {...register('username')}
            error={Boolean(errors.username)}
            helperText={errors.username?.message}
          />

          <TextField
            label="Nickname"
            fullWidth
            margin="normal"
            {...register('nickname')}
            error={Boolean(errors.nickname)}
            helperText={errors.nickname?.message}
          />

          <TextField
            label="Password"
            type="password"
            fullWidth
            margin="normal"
            {...register('password')}
            error={Boolean(errors.password)}
            helperText={errors.password?.message}
          />

          <Button
            type="submit"
            variant="contained"
            fullWidth
            size="large"
            disabled={isSubmitting}
            sx={{ mt: 3 }}
          >
            {isSubmitting ? 'Registering...' : 'Register'}
          </Button>

          <Button
            fullWidth
            sx={{ mt: 1 }}
            onClick={() => navigate('/login')}
          >
            Already have an account? Login
          </Button>

          <Button
            fullWidth
            sx={{ mt: 1 }}
            onClick={() => navigate('/')}
          >
            Back to Home
          </Button>
        </Box>
      </Paper>
    </Container>
  )
}