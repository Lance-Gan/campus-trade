import {
  Alert,
  Box,
  Button,
  Chip,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import {
  getAdminGoods,
  updateAdminGoodsStatus,
  type AdminGoodsQuery,
} from '../../api/adminGoodsApi'
import { getCategories } from '../../api/categoryApi'
import type { GoodsStatus } from '../../api/goodsApi'
import { getErrorMessage } from '../../api/result'
import { formatDateTime } from '../../utils/format'
import { useNavigate } from 'react-router-dom'

const statusOptions: GoodsStatus[] = [
  'PENDING',
  'ON_SALE',
  'SOLD',
  'OFF_SHELF',
  'REJECTED',
  'ADMIN_REMOVED',
  'DELETED',
]

function getStatusColor(
  status: GoodsStatus
): 'success' | 'warning' | 'error' | 'info' | 'default' {
  if (status === 'ON_SALE') {
    return 'success'
  }

  if (status === 'PENDING' || status === 'RESERVED') {
    return 'warning'
  }

  if (status === 'REJECTED' || status === 'ADMIN_REMOVED') {
    return 'error'
  }

  if (status === 'SOLD') {
    return 'info'
  }

  return 'default'
}

export default function AdminGoodsPage() {
  const queryClient = useQueryClient()

  const [keywordInput, setKeywordInput] = useState('')
  const [categoryIdInput, setCategoryIdInput] = useState(0)
  const [statusInput, setStatusInput] = useState('ALL')
  const [query, setQuery] = useState<AdminGoodsQuery>({})
  const navigate = useNavigate()

  const {
    data: goods,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['adminGoods', query],
    queryFn: () => getAdminGoods(query),
  })

  const { data: categoryResult } = useQuery({
    queryKey: ['categories'],
    queryFn: getCategories,
  })

  const categories = categoryResult?.data ?? []


  const updateStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: GoodsStatus }) =>
      updateAdminGoodsStatus(id, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminGoods'] })
      queryClient.invalidateQueries({ queryKey: ['goods'] })
      queryClient.invalidateQueries({ queryKey: ['latestGoods'] })
      queryClient.invalidateQueries({ queryKey: ['myGoods'] })
    },
  })

  const searchGoods = () => {
    const nextQuery: AdminGoodsQuery = {}

    if (keywordInput.trim()) {
      nextQuery.keyword = keywordInput.trim()
    }

    if (categoryIdInput > 0) {
      nextQuery.categoryId = categoryIdInput
    }

    if (statusInput !== 'ALL') {
      nextQuery.status = statusInput as GoodsStatus
    }

    setQuery(nextQuery)
  }

  const resetFilters = () => {
    setKeywordInput('')
    setCategoryIdInput(0)
    setStatusInput('ALL')
    setQuery({})
  }

  const changeStatus = (id: number, status: GoodsStatus) => {
    updateStatusMutation.mutate({ id, status })
  }

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
          Goods Management
        </Typography>

        <Typography color="text.secondary">
          Review, approve, reject, and manage goods across the marketplace.
        </Typography>
      </Box>

      {updateStatusMutation.error && (
        <Alert severity="error">
          {getErrorMessage(updateStatusMutation.error)}
        </Alert>
      )}

      <Paper sx={{ p: 3 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <TextField
            label="Keyword"
            value={keywordInput}
            onChange={(event) => setKeywordInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                searchGoods()
              }
            }}
          />

          <TextField
            select
            label="Category"
            sx={{ minWidth: 180 }}
            value={categoryIdInput}
            onChange={(event) => setCategoryIdInput(Number(event.target.value))}
          >
            <MenuItem value={0}>All Categories</MenuItem>

            {categories.map((category) => (
              <MenuItem key={category.id} value={category.id}>
                {category.name}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            label="Status"
            sx={{ minWidth: 160 }}
            value={statusInput}
            onChange={(event) => setStatusInput(event.target.value)}
          >
            <MenuItem value="ALL">All Statuses</MenuItem>

            {statusOptions.map((status) => (
              <MenuItem key={status} value={status}>
                {status}
              </MenuItem>
            ))}
          </TextField>

          <Button variant="contained" onClick={searchGoods}>
            Search
          </Button>

          <Button variant="outlined" onClick={resetFilters}>
            Reset
          </Button>
        </Stack>
      </Paper>

      <Paper sx={{ p: 3 }}>
        {isLoading && <Typography>Loading goods...</Typography>}

        {error && <Alert severity="error">Failed to load goods.</Alert>}

        {!isLoading && !error && (
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Image</TableCell>
                <TableCell>Title</TableCell>
                <TableCell>Seller</TableCell>
                <TableCell>Category</TableCell>
                <TableCell>Price</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Views</TableCell>
                <TableCell>Updated At</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>

            <TableBody>
              {(goods ?? []).map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <Box
                      component="img"
                      src={item.mainImage || 'https://placehold.co/120x80?text=No+Image'}
                      alt={item.title}
                      sx={{
                        width: 96,
                        height: 64,
                        objectFit: 'cover',
                        borderRadius: 1,
                      }}
                    />
                  </TableCell>

                  <TableCell>
                    <Button
                        variant="text"
                        sx={{ textTransform: 'none', justifyContent: 'flex-start' }}
                        onClick={() => navigate(`/admin/goods/${item.id}`)}
                    >
                        {item.title}
                    </Button>

                    <Typography variant="body2" color="text.secondary">
                        Views: {item.viewCount} · Collects: {item.collectCount}
                    </Typography>
                  </TableCell>

                  <TableCell>{item.sellerName}</TableCell>
                  <TableCell>{item.categoryName}</TableCell>
                  <TableCell>${item.price}</TableCell>

                  <TableCell>
                    <Chip
                      label={item.status}
                      color={getStatusColor(item.status)}
                      size="small"
                    />
                  </TableCell>

                  <TableCell>{item.viewCount}</TableCell>
                  <TableCell>{formatDateTime(item.updatedAt)}</TableCell>

                  <TableCell align="right">
                    <Button
                      size="small"
                      disabled={item.status === 'ON_SALE'}
                      onClick={() => changeStatus(item.id, 'ON_SALE')}
                    >
                      Approve
                    </Button>

                    <Button
                      size="small"
                      color="error"
                      disabled={item.status === 'REJECTED'}
                      onClick={() => changeStatus(item.id, 'REJECTED')}
                    >
                      Reject
                    </Button>

                    <Button
                      size="small"
                      color="warning"
                      disabled={item.status === 'ADMIN_REMOVED' || item.status === 'DELETED'}
                      onClick={() => changeStatus(item.id, 'ADMIN_REMOVED')}
                    >
                      Remove
                    </Button>
                  </TableCell>
                </TableRow>
              ))}

              {(goods ?? []).length === 0 && (
                <TableRow>
                  <TableCell colSpan={9}>
                    <Typography color="text.secondary">
                      No goods found.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </Paper>
    </Stack>
  )
}