import {
  Alert,
  Box,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { getAdminCollects } from '../../api/collectApi'
import { formatDateTime } from '../../utils/format'
import { Button, MenuItem, TextField } from '@mui/material'
import { useState } from 'react'
import { getCategories } from '../../api/categoryApi'

export default function AdminCollectPage() {
  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['adminCollects'],
    queryFn: getAdminCollects,
  })

  const collects = data ?? []

  const [categoryId, setCategoryId] = useState(0)

  const { data: categoryResult } = useQuery({
    queryKey: ['categories'],
    queryFn: getCategories,
  })

  const categories = categoryResult?.data ?? []

  const filteredCollects = categoryId > 0
  ? collects.filter((item) => item.categoryId === categoryId)
  : collects

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4" sx={{ fontWeight: 'bold' }} gutterBottom>
          Collect Management
        </Typography>

        <Typography color="text.secondary">
          View collect records across the marketplace.
        </Typography>
      </Box>

      <Paper sx={{ p: 3 }}>
        <Stack direction="row" spacing={2} sx={{ mb: 2 }}>
            <TextField
                select
                label="Category"
                sx={{ minWidth: 220 }}
                value={categoryId}
                onChange={(event) => setCategoryId(Number(event.target.value))}
            >
                <MenuItem value={0}>All Categories</MenuItem>

                {categories.map((category) => (
                <MenuItem key={category.id} value={category.id}>
                    {category.name}
                </MenuItem>
                ))}
            </TextField>

            <Button variant="outlined" onClick={() => setCategoryId(0)}>
                Reset
            </Button>
        </Stack>

        {isLoading && <Typography>Loading collects...</Typography>}

        {error && <Alert severity="error">Failed to load collects.</Alert>}

        {!isLoading && !error && (
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>ID</TableCell>
                <TableCell>User</TableCell>
                <TableCell>Goods</TableCell>
                <TableCell>Goods Status</TableCell>
                <TableCell>Created At</TableCell>
              </TableRow>
            </TableHead>

            <TableBody>
              {filteredCollects.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>{item.id}</TableCell>
                  <TableCell>{item.username}</TableCell>

                  <TableCell>
                    <Button
                        variant="text"
                        sx={{ textTransform: 'none' }}
                        disabled={item.goodsStatus !== 'ON_SALE'}
                        onClick={() => window.open(`/goods/${item.goodsId}`, '_blank')}
                    >
                        {item.goodsTitle}
                    </Button>

                    <Typography variant="body2" color="text.secondary">
                        {item.categoryName}
                    </Typography>
                  </TableCell>
                  
                  <TableCell>{item.goodsStatus}</TableCell>
                  <TableCell>{formatDateTime(item.createdAt)}</TableCell>
                </TableRow>
              ))}

              {collects.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5}>
                    <Typography color="text.secondary">
                      No collects found.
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