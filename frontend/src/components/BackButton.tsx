import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { Button } from '@mui/material'
import { useNavigate } from 'react-router-dom'

type BackButtonProps = {
  fallbackPath: string
}

export default function BackButton({ fallbackPath }: BackButtonProps) {
  const navigate = useNavigate()

  const goBack = () => {
    if (window.history.length > 1) {
      navigate(-1)
      return
    }

    navigate(fallbackPath)
  }

  return (
    <Button startIcon={<ArrowBackIcon />} onClick={goBack}>
      Back
    </Button>
  )
}