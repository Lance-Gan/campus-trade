import {
  Alert,
  Box,
  Button,
  Chip,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material'
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  getAdminGoods,
  updateAdminGoodsStatus,
} from '../../api/adminGoodsApi'
import { getCategories } from '../../api/categoryApi'
import type { GoodsStatus } from '../../api/goodsApi'
import { getErrorMessage } from '../../api/result'
import AdminFilterPanel from '../../components/admin/AdminFilterPanel'
import AdminPageHeader from '../../components/admin/AdminPageHeader'
import AdminTableCard from '../../components/admin/AdminTableCard'
import SearchBar, { type SearchOption } from '../../components/SearchBar'
import { formatDateTime } from '../../utils/format'

type GoodsSearchField = 'TITLE' | 'SELLER' | 'CATEGORY'
type GoodsStatusFilter = 'ALL' | GoodsStatus

const goodsSearchOptions: SearchOption<GoodsSearchField>[] = [
  { label: 'Title', value: 'TITLE' },
  { label: 'Seller', value: 'SELLER' },
  { label: 'Category', value: 'CATEGORY' },
]

const statusOptions: GoodsStatus[] = [
  'PENDING',
  'ON_SALE',
  'RESERVED',
  'SOLD',
  'OFF_SHELF',
  'REJECTED',
  'ADMIN_REMOVED',
  'DELETED',
]

function getStatusColor(
  status: GoodsStatus,
): 'success' | 'warning' | 'error' | 'info' | 'default' {
  if (status === 'ON_SALE') return 'success'
  if (status === 'PENDING' || status === 'RESERVED') return 'warning'
  if (status === 'REJECTED' || status === 'ADMIN_REMOVED' || status === 'DELETED') {
    return 'error'
  }
  if (status === 'SOLD') return 'info'
  return 'default'
}

export default function AdminGoodsPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [searchField, setSearchField] = useState<GoodsSearchField>('TITLE')
  const [keyword, setKeyword] = useState('')
  const [categoryId, setCategoryId] = useState(0)
  const [status, setStatus] = useState<GoodsStatusFilter>('ALL')

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminGoods'],
    queryFn: () => getAdminGoods({}),
  })

  const { data: categoryResult } = useQuery({
    queryKey: ['categories'],
    queryFn: getCategories,
  })

  const goods = useMemo(() => data ?? [], [data])
  const categories = categoryResult?.data ?? []

  const filteredGoods = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase()

    return goods.filter((item) => {
      const searchableValue =
        searchField === 'TITLE'
          ? item.title
          : searchField === 'SELLER'
            ? item.sellerName
            : item.categoryName

      return (
        (!normalizedKeyword || searchableValue.toLowerCase().includes(normalizedKeyword)) &&
        (categoryId === 0 || item.categoryId === categoryId) &&
        (status === 'ALL' || item.status === status)
      )
    })
  }, [categoryId, goods, keyword, searchField, status])

  const updateStatusMutation = useMutation({
    mutationFn: ({ id, status: nextStatus }: { id: number; status: GoodsStatus }) =>
      updateAdminGoodsStatus(id, { status: nextStatus }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adminGoods'] })
      void queryClient.invalidateQueries({ queryKey: ['goods'] })
      void queryClient.invalidateQueries({ queryKey: ['latestGoods'] })
      void queryClient.invalidateQueries({ queryKey: ['myGoods'] })
    },
  })

  const changeStatus = (id: number, nextStatus: GoodsStatus) => {
    updateStatusMutation.mutate({ id, status: nextStatus })
  }

  return (
    <Stack spacing={3}>
      <AdminPageHeader
        title="Goods Management"
        description="Search, review, approve, reject, and remove marketplace goods."
      />

      {updateStatusMutation.error && (
        <Alert severity="error">{getErrorMessage(updateStatusMutation.error)}</Alert>
      )}
      {error && <Alert severity="error">Failed to load goods.</Alert>}

      <AdminFilterPanel resultCount={filteredGoods.length} totalCount={goods.length}>
        <SearchBar
          field={searchField}
          keyword={keyword}
          options={goodsSearchOptions}
          placeholder="Enter goods keyword"
          onFieldChange={setSearchField}
          onKeywordChange={setKeyword}
          onReset={() => {
            setSearchField('TITLE')
            setKeyword('')
            setCategoryId(0)
            setStatus('ALL')
          }}
        >
          <TextField
            select
            size="small"
            label="Category"
            value={categoryId}
            onChange={(event) => setCategoryId(Number(event.target.value))}
            sx={{ width: { xs: '100%', sm: 220 } }}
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
            size="small"
            label="Status"
            value={status}
            onChange={(event) => setStatus(event.target.value as GoodsStatusFilter)}
            sx={{ width: { xs: '100%', sm: 220 } }}
          >
            <MenuItem value="ALL">All Statuses</MenuItem>
            {statusOptions.map((item) => (
              <MenuItem key={item} value={item}>{item}</MenuItem>
            ))}
          </TextField>
        </SearchBar>
      </AdminFilterPanel>

      {isLoading ? (
        <Typography>Loading goods...</Typography>
      ) : (
        <AdminTableCard>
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
              {filteredGoods.map((item) => (
                <TableRow key={item.id} hover>
                  <TableCell>
                    <Box
                      component="img"
                      src={item.mainImage || 'https://placehold.co/120x80?text=No+Image'}
                      alt={item.title}
                      sx={{ width: 96, height: 64, objectFit: 'cover', borderRadius: 1 }}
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
              {filteredGoods.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9}>
                    <Typography color="text.secondary">No goods found.</Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </AdminTableCard>
      )}
    </Stack>
  )
}
