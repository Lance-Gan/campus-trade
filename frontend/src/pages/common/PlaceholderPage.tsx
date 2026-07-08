import { Container, Paper, Typography } from '@mui/material'

type PlaceholderPageProps = {
  title: string
  description?: string
}

export default function PlaceholderPage({ title, description }: PlaceholderPageProps) {
  return (
    <Container sx={{ py: 4 }}>
      <Paper sx={{ p: 4 }}>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
          {title}
        </Typography>

        <Typography color="text.secondary">
          {description || 'This page will be implemented in a later stage.'}
        </Typography>
      </Paper>
    </Container>
  )
}