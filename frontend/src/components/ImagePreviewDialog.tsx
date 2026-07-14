import CloseIcon from '@mui/icons-material/Close'
import { Dialog, IconButton, Box } from '@mui/material'

type ImagePreviewDialogProps = {
  open: boolean
  imageUrl: string
  alt: string
  onClose: () => void
}

export default function ImagePreviewDialog({
  open,
  imageUrl,
  alt,
  onClose,
}: 
ImagePreviewDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="lg"
      fullWidth
      slotProps={{
        paper: {
          sx: {
          bgcolor: 'transparent',
          boxShadow: 'none',
          position: 'relative',
          },
        },
      }}
    >
      <IconButton
        aria-label="Close image preview"
        onClick={onClose}
        sx={{
          position: 'absolute',
          top: 8,
          right: 8,
          bgcolor: 'background.paper',
          zIndex: 1,
        }}
      >
        <CloseIcon />
      </IconButton>

      <Box
        component="img"
        src={imageUrl}
        alt={alt}
        sx={{
          width: '100%',
          maxHeight: '85vh',
          objectFit: 'contain',
          borderRadius: 2,
          bgcolor: 'background.paper',
        }}
      />
    </Dialog>
  )
}