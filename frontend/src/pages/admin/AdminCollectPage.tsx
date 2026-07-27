import {
  Alert,
  Button,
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
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { getCategories } from '../../api/categoryApi'
import { getAdminCollects } from '../../api/collectApi'
import AdminFilterPanel from '../../components/admin/AdminFilterPanel'
import AdminPageHeader from '../../components/admin/AdminPageHeader'
import AdminTableCard from '../../components/admin/AdminTableCard'
import SearchBar, { type SearchOption } from '../../components/SearchBar'
import { formatDateTime } from '../../utils/format'

type CollectSearchField = 'GOODS' | 'USER'

const collectSearchOptions: SearchOption<CollectSearchField>[] = [
  { label: 'Goods', value: 'GOODS' },
  { label: 'User', value: 'USER' },
]

export default function AdminCollectPage() {
  const navigate = useNavigate()
  const [searchField, setSearchField] = useState<CollectSearchField>('GOODS')
  const [keyword, setKeyword] = useState('')
  const [categoryId, setCategoryId] = useState(0)

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminCollects'],
    queryFn: getAdminCollects,
  })

  const { data: categoryResult } = useQuery({
    queryKey: ['categories'],
    queryFn: getCategories,
  })

  const collects = useMemo(() => data ?? [], [data])
  const categories = categoryResult?.data ?? []

  const filteredCollects = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase()

    return collects.filter((item) => {
      const matchesCategory = categoryId === 0 || item.categoryId === categoryId
      const searchableValue =
        searchField === 'GOODS' ? item.goodsTitle : item.username
      const matchesKeyword =
        !normalizedKeyword || searchableValue.toLowerCase().includes(normalizedKeyword)

      return matchesCategory && matchesKeyword
    })
  }, [categoryId, collects, keyword, searchField])

  return (
    <Stack spacing={3}>
      <AdminPageHeader
        title="Collect Management"
        description="Search and review user collect records."
      />

      {error && <Alert severity="error">Failed to load collects.</Alert>}

      <AdminFilterPanel
        resultCount={filteredCollects.length}
        totalCount={collects.length}
      >
        <SearchBar
          field={searchField}
          keyword={keyword}
          options={collectSearchOptions}
          placeholder="Enter collect keyword"
          onFieldChange={setSearchField}
          onKeywordChange={setKeyword}
          onReset={() => {
            setSearchField('GOODS')
            setKeyword('')
            setCategoryId(0)
          }}
        >
          <TextField
            select
            size="small"
            label="Category"
            value={categoryId}
            onChange={(event) => setCategoryId(Number(event.target.value))}
            sx={{ width: { xs: '100%', sm: 240 } }}
          >
            <MenuItem value={0}>All Categories</MenuItem>
            {categories.map((category) => (
              <MenuItem key={category.id} value={category.id}>
                {category.name}
              </MenuItem>
            ))}
          </TextField>
        </SearchBar>
      </AdminFilterPanel>

      {isLoading ? (
        <Typography>Loading collects...</Typography>
      ) : (
        <AdminTableCard>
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
                <TableRow key={item.id} hover>
                  <TableCell>{item.id}</TableCell>
                  <TableCell>{item.username}</TableCell>
                  <TableCell>
                    <Button
                      variant="text"
                      sx={{ textTransform: 'none' }}
                      onClick={() => navigate(`/admin/goods/${item.goodsId}`)}
                    >
                      {item.goodsTitle}
                    </Button>
                  </TableCell>
                  <TableCell>{item.goodsStatus}</TableCell>
                  <TableCell>{formatDateTime(item.createdAt)}</TableCell>
                </TableRow>
              ))}
              {filteredCollects.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5}>
                    <Typography color="text.secondary">No collects found.</Typography>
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
