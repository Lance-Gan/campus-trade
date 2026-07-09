import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CardMedia,
  Chip,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { getCategories } from '../../api/categoryApi'
import { getGoodsList } from '../../api/goodsApi'
import { formatDateTime } from '../../utils/format'

export default function GoodsListPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const keywordFromUrl = searchParams.get('keyword') || ''
  const categoryIdFromUrl = searchParams.get('categoryId')
  const categoryId = categoryIdFromUrl ? Number(categoryIdFromUrl) : undefined

  const [keywordInput, setKeywordInput] = useState(keywordFromUrl)

  const goodsQuery = useMemo(
    () => ({
      keyword: keywordFromUrl || undefined,
      categoryId,
    }),
    [keywordFromUrl, categoryId]
  )

  const {
    data: goods,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['goods', goodsQuery],
    queryFn: () => getGoodsList(goodsQuery),
  })

  const { data: categoryResult } = useQuery({
    queryKey: ['categories'],
    queryFn: getCategories,
  })

  const categories = categoryResult?.data ?? []

  const searchGoods = () => {
    const nextParams = new URLSearchParams(searchParams)

    if (keywordInput.trim()) {
      nextParams.set('keyword', keywordInput.trim())
    } else {
      nextParams.delete('keyword')
    }

    setSearchParams(nextParams)
  }

  const selectCategory = (id?: number) => {
    const nextParams = new URLSearchParams(searchParams)

    if (id) {
      nextParams.set('categoryId', String(id))
    } else {
      nextParams.delete('categoryId')
    }

    setSearchParams(nextParams)
  }

  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 4 }}>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
          Goods
        </Typography>

        <Typography color="text.secondary">
          Browse second-hand goods from campus students.
        </Typography>
      </Paper>

      <Paper sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Stack direction="row" spacing={2}>
            <TextField
              label="Search goods"
              fullWidth
              value={keywordInput}
              onChange={(event) => setKeywordInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  searchGoods()
                }
              }}
            />

            <Button variant="contained" onClick={searchGoods}>
              Search
            </Button>
          </Stack>

          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            <Chip
              label="All"
              clickable
              color={!categoryId ? 'primary' : 'default'}
              onClick={() => selectCategory(undefined)}
            />

            {categories.map((category) => (
              <Chip
                key={category.id}
                label={category.name}
                clickable
                color={categoryId === category.id ? 'primary' : 'default'}
                onClick={() => selectCategory(category.id)}
              />
            ))}
          </Stack>
        </Stack>
      </Paper>

      {isLoading && <Typography>Loading goods...</Typography>}

      {error && <Alert severity="error">Failed to load goods.</Alert>}

      {!isLoading && !error && (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
            gap: 2,
          }}
        >
          {(goods ?? []).map((item) => (
            <Card
              key={item.id}
              sx={{ cursor: 'pointer' }}
              onClick={() => navigate(`/goods/${item.id}`)}
            >
              <CardMedia
                component="img"
                height="160"
                image={item.mainImage || 'https://placehold.co/600x400?text=No+Image'}
                alt={item.title}
              />

              <CardContent>
                <Stack spacing={1}>
                  <Typography variant="h6" component="h2" sx={{ fontWeight: 'bold' }} noWrap>
                    {item.title}
                  </Typography>

                  <Typography color="primary" sx={{ fontWeight: 'bold' }}>
                    ${item.price}
                  </Typography>

                  <Typography variant="body2" color="text.secondary">
                    {item.categoryName}
                  </Typography>

                  <Typography variant="body2" color="text.secondary">
                    Seller: {item.sellerName}
                  </Typography>

                  <Typography variant="caption" color="text.secondary">
                    Published: {formatDateTime(item.createdAt)}
                  </Typography>
                </Stack>
              </CardContent>
            </Card>
          ))}

          {(goods ?? []).length === 0 && (
            <Paper sx={{ p: 4 }}>
              <Typography color="text.secondary">
                No goods found.
              </Typography>
            </Paper>
          )}
        </Box>
      )}
    </Stack>
  )
}