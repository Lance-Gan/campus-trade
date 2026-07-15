import { Avatar, Badge, Box } from '@mui/material'

type OnlineAvatarProps = {
  name: string
  src?: string | null
  online?: boolean | null
  size?: number
}

export default function OnlineAvatar({
  name,
  src,
  online = false,
  size = 40,
}: OnlineAvatarProps) {
  const initial = name ? name.slice(0, 1).toUpperCase() : '?'

  return (
    <Badge
      overlap="circular"
      anchorOrigin={{
        vertical: 'bottom',
        horizontal: 'right',
      }}
      badgeContent={
        <Box
          aria-label={online ? 'Online' : 'Offline'}
          sx={{
            width: 12,
            height: 12,
            borderRadius: '50%',
            bgcolor: online ? 'success.main' : 'background.paper',
            border: online ? '2px solid white' : '2px solid',
            borderColor: online ? 'white' : 'grey.500',
            boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.08)',
          }}
        />
      }
    >
      <Avatar
        src={src || undefined}
        sx={{
          width: size,
          height: size,
        }}
      >
        {initial}
      </Avatar>
    </Badge>
  )
}