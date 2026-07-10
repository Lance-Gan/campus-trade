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
import { getAdminAddresses } from '../../api/addressApi'
import { formatDateTime } from '../../utils/format'

export default function AdminAddressPage() {
  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['adminAddresses'],
    queryFn: getAdminAddresses,
  })

  const addresses = data ?? []

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4" sx={{ fontWeight: 'bold' }} gutterBottom>
          Address Management
        </Typography>

        <Typography color="text.secondary">
          View user address records across the marketplace.
        </Typography>
      </Box>

      <Paper sx={{ p: 3 }}>
        {isLoading && <Typography>Loading addresses...</Typography>}

        {error && <Alert severity="error">Failed to load addresses.</Alert>}

        {!isLoading && !error && (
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
                {addresses.map((address) => (
                    <TableRow key={address.id}>
                    <TableCell>{address.id}</TableCell>
                    <TableCell>{address.username}</TableCell>
                    <TableCell>{address.fullName}</TableCell>
                    <TableCell>{address.phone}</TableCell>

                    <TableCell>
                        <Typography variant="body2">
                        {address.addressLine1}
                        </Typography>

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
              {addresses.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7}>
                    <Typography color="text.secondary">
                      No addresses found.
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