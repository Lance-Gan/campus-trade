import {
  Alert,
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
import { getAdminAddresses } from '../../api/addressApi'
import AdminFilterPanel from '../../components/admin/AdminFilterPanel'
import AdminPageHeader from '../../components/admin/AdminPageHeader'
import AdminTableCard from '../../components/admin/AdminTableCard'
import SearchBar from '../../components/SearchBar'
import {
  addressSearchOptions,
  matchesAddressSearch,
  type AddressSearchField,
} from '../../utils/addressSearch'
import { formatDateTime } from '../../utils/format'

export default function AdminAddressPage() {
  const [searchField, setSearchField] = useState<AddressSearchField>('USER')
  const [keyword, setKeyword] = useState('')
  const [stateFilter, setStateFilter] = useState('ALL')
  const [countryFilter, setCountryFilter] = useState('ALL')

  const { data, isLoading, error } = useQuery({
    queryKey: ['adminAddresses'],
    queryFn: getAdminAddresses,
  })

  const addresses = useMemo(() => data ?? [], [data])

  const states = useMemo(
    () => Array.from(new Set(addresses.map((address) => address.state).filter(Boolean))).sort(),
    [addresses],
  )
  const countries = useMemo(
    () => Array.from(new Set(addresses.map((address) => address.country).filter(Boolean))).sort(),
    [addresses],
  )

  const filteredAddresses = useMemo(
    () =>
      addresses.filter(
        (address) =>
          matchesAddressSearch(address, searchField, keyword) &&
          (stateFilter === 'ALL' || address.state === stateFilter) &&
          (countryFilter === 'ALL' || address.country === countryFilter),
      ),
    [addresses, countryFilter, keyword, searchField, stateFilter],
  )

  return (
    <Stack spacing={3}>
      <AdminPageHeader
        title="Address Management"
        description="Search and review user address records across the marketplace."
      />

      {error && <Alert severity="error">Failed to load addresses.</Alert>}

      <AdminFilterPanel
        resultCount={filteredAddresses.length}
        totalCount={addresses.length}
      >
        <SearchBar
          field={searchField}
          keyword={keyword}
          options={addressSearchOptions}
          placeholder="Enter address keyword"
          onFieldChange={setSearchField}
          onKeywordChange={setKeyword}
          onReset={() => {
            setSearchField('USER')
            setKeyword('')
            setStateFilter('ALL')
            setCountryFilter('ALL')
          }}
        >
          <TextField
            select
            size="small"
            label="State"
            value={stateFilter}
            onChange={(event) => setStateFilter(event.target.value)}
            sx={{ width: { xs: '100%', sm: 180 } }}
          >
            <MenuItem value="ALL">All States</MenuItem>
            {states.map((state) => (
              <MenuItem key={state} value={state}>{state}</MenuItem>
            ))}
          </TextField>
          <TextField
            select
            size="small"
            label="Country"
            value={countryFilter}
            onChange={(event) => setCountryFilter(event.target.value)}
            sx={{ width: { xs: '100%', sm: 200 } }}
          >
            <MenuItem value="ALL">All Countries</MenuItem>
            {countries.map((country) => (
              <MenuItem key={country} value={country}>{country}</MenuItem>
            ))}
          </TextField>
        </SearchBar>
      </AdminFilterPanel>

      {isLoading ? (
        <Typography>Loading addresses...</Typography>
      ) : (
        <AdminTableCard>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>ID</TableCell>
                <TableCell>User</TableCell>
                <TableCell>Receiver</TableCell>
                <TableCell>Phone</TableCell>
                <TableCell>Address</TableCell>
                <TableCell>Default</TableCell>
                <TableCell>Updated At</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {filteredAddresses.map((address) => (
                <TableRow key={address.id} hover>
                  <TableCell>{address.id}</TableCell>
                  <TableCell>{address.username}</TableCell>
                  <TableCell>{address.fullName}</TableCell>
                  <TableCell>{address.phone}</TableCell>
                  <TableCell>
                    <Typography variant="body2">{address.addressLine1}</Typography>
                    {address.addressLine2 && (
                      <Typography variant="body2" color="text.secondary">
                        {address.addressLine2}
                      </Typography>
                    )}
                    <Typography variant="body2" color="text.secondary">
                      {address.suburb} {address.state} {address.postcode}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {address.country}
                    </Typography>
                  </TableCell>
                  <TableCell>{address.defaultFlag ? 'Yes' : 'No'}</TableCell>
                  <TableCell>{formatDateTime(address.updatedAt)}</TableCell>
                </TableRow>
              ))}
              {filteredAddresses.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7}>
                    <Typography color="text.secondary">No addresses found.</Typography>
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
