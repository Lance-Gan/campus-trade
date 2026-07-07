import { useQuery } from '@tanstack/react-query'
import { getCategories } from '../../api/categoryApi'
import { Box, Chip, Container, Typography } from '@mui/material'

export default function HomePage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['categories'],
    queryFn: getCategories,
  })

  const categories = data?.data ?? []

  return (
    <Container sx={{ py: 4 }}>
      <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
        Second-hand Trading Platform
      </Typography>

      <Typography color="text.secondary" sx={{ mb: 3 }}>
        A modern full-stack project built with React, TypeScript, Spring Boot 4.1.0, and JPA
      </Typography>

      <Typography variant="h6" gutterBottom>
        Product Categories
      </Typography>

      {isLoading && <Typography>Loading...</Typography>}

      {error && <Typography color="error">Failed to load categories</Typography>}

      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        {categories.map((item) => (
          <Chip key={item.id} label={item.name} clickable />
        ))}
      </Box>
    </Container>
  )
}