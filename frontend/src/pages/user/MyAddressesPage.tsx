import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import {
  createAddress,
  deleteAddress,
  getMyAddresses,
  setDefaultAddress,
  updateAddress,
  type Address,
  type AddressFormData,
} from '../../api/addressApi'
import { getErrorMessage } from '../../api/result'
import { formatDateTime } from '../../utils/format'
import { TextField } from '@mui/material'
import { useConfirmDialog } from '../../hooks/useConfirmDialog'

const defaultForm: AddressFormData = {
  fullName: '',
  phone: '',
  addressLine1: '',
  addressLine2: '',
  suburb: '',
  state: 'VIC',
  postcode: '',
  country: 'Australia',
  defaultFlag: false,
}

export default function MyAddressesPage() {
  const queryClient = useQueryClient()

  const [open, setOpen] = useState(false)
  const [editingAddress, setEditingAddress] = useState<Address | null>(null)
  const [formData, setFormData] = useState<AddressFormData>(defaultForm)
  const [errorMessage, setErrorMessage] = useState('')
  const {confirm,confirmDialog,} = useConfirmDialog()

  const {
    data,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['myAddresses'],
    queryFn: getMyAddresses,
  })

  const addresses = data ?? []

  const refreshAddresses = () => {
    queryClient.invalidateQueries({ queryKey: ['myAddresses'] })
    queryClient.invalidateQueries({ queryKey: ['adminAddresses'] })
  }

  const createMutation = useMutation({
    mutationFn: createAddress,
    onSuccess: () => {
      refreshAddresses()
      closeDialog()
    },
    onError: (error) => setErrorMessage(getErrorMessage(error)),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: AddressFormData }) =>
      updateAddress(id, data),
    onSuccess: () => {
      refreshAddresses()
      closeDialog()
    },
    onError: (error) => setErrorMessage(getErrorMessage(error)),
  })

  const deleteMutation = useMutation({
    mutationFn: deleteAddress,
    onSuccess: refreshAddresses,
  })

  const defaultMutation = useMutation({
    mutationFn: setDefaultAddress,
    onSuccess: refreshAddresses,
  })

  const openCreateDialog = () => {
    setEditingAddress(null)
    setFormData(defaultForm)
    setErrorMessage('')
    setOpen(true)
  }

  const openEditDialog = (address: Address) => {
    setEditingAddress(address)
    setFormData({
        fullName: address.fullName,
        phone: address.phone,
        addressLine1: address.addressLine1,
        addressLine2: address.addressLine2 || '',
        suburb: address.suburb,
        state: address.state,
        postcode: address.postcode,
        country: address.country,
        defaultFlag: address.defaultFlag,
    })
    setErrorMessage('')
    setOpen(true)
  }

  const closeDialog = () => {
    setOpen(false)
    setEditingAddress(null)
    setFormData(defaultForm)
    setErrorMessage('')
  }

  const handleSubmit = () => {
    setErrorMessage('')

    if (!formData.fullName.trim()) {
        setErrorMessage('Full name is required.')
        return
    }

    if (!formData.phone.trim()) {
        setErrorMessage('Phone is required.')
        return
    }

    if (!formData.addressLine1.trim()) {
        setErrorMessage('Address line 1 is required.')
        return
    }

    if (!formData.suburb.trim()) {
        setErrorMessage('Suburb is required.')
        return
    }

    if (!formData.state.trim()) {
        setErrorMessage('State is required.')
        return
    }

    if (!formData.postcode.trim()) {
        setErrorMessage('Postcode is required.')
        return
    }

    const payload: AddressFormData = {
        fullName: formData.fullName.trim(),
        phone: formData.phone.trim(),
        addressLine1: formData.addressLine1.trim(),
        addressLine2: formData.addressLine2.trim(),
        suburb: formData.suburb.trim(),
        state: formData.state.trim().toUpperCase(),
        postcode: formData.postcode.trim(),
        country: formData.country.trim(),
        defaultFlag: formData.defaultFlag,
    }

    if (editingAddress) {
      updateMutation.mutate({ id: editingAddress.id, data: payload })
      return
    }

    createMutation.mutate(payload)
  }

  const handleDelete = (address: Address,) => {
  confirm({
    title: 'Delete address',
    message:
      `Delete the address for ` +
      `"${address.fullName}"?`,
    confirmText: 'Delete',
    color: 'error',
    onConfirm: () => {deleteMutation.mutate(address.id)},
  })
}

  return (
    <>
    <Stack spacing={3}>
      <Paper sx={{ p: 4 }}>
        <Typography variant="h4" sx={{ fontWeight: 'bold' }} gutterBottom>
          My Addresses
        </Typography>

        <Typography color="text.secondary">
          Manage your delivery and contact addresses.
        </Typography>
      </Paper>

      {(error || deleteMutation.error || defaultMutation.error) && (
        <Alert severity="error">
          {getErrorMessage(error || deleteMutation.error || defaultMutation.error)}
        </Alert>
      )}

      <Paper sx={{ p: 3 }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
          <Typography variant="h6" sx={{ fontWeight: 'bold' }}>
            Address List
          </Typography>

          <Button variant="contained" onClick={openCreateDialog}>
            New Address
          </Button>
        </Stack>

        {isLoading && <Typography>Loading addresses...</Typography>}

        {!isLoading && (
          <Stack spacing={2}>
            {addresses.map((address) => (
              <Paper key={address.id} variant="outlined" sx={{ p: 2 }}>
                <Stack spacing={1}>
                  <Stack direction="row"  sx={{ justifyContent: 'space-between', alignItems: 'center'}}>
                    <Box>
                      <Typography sx={{ fontWeight: 'bold' }}>
                          {address.fullName} · {address.phone}
                      </Typography>

                      <Typography color="text.secondary">
                        {address.addressLine1}
                      </Typography>

                      {address.addressLine2 && (
                      <Typography color="text.secondary">
                        {address.addressLine2}
                      </Typography>
                      )}

                      <Typography color="text.secondary">
                        {address.suburb.toUpperCase()} {address.state.toUpperCase()} {address.postcode}
                      </Typography>

                      <Typography color="text.secondary">
                        {address.country}
                      </Typography>

                      <Typography variant="caption" color="text.secondary">
                        Updated: {formatDateTime(address.updatedAt)}
                      </Typography>
                    </Box>

                    {address.defaultFlag && (
                      <Typography color="primary" sx={{ fontWeight: 'bold' }}>
                        Default
                      </Typography>
                    )}
                  </Stack>

                  <Stack direction="row" spacing={1}>
                    <Button size="small" onClick={() => openEditDialog(address)}>
                      Edit
                    </Button>

                    <Button
                      size="small"
                      disabled={address.defaultFlag}
                      onClick={() => defaultMutation.mutate(address.id)}
                    >
                      Set Default
                    </Button>

                    <Button
                      size="small"
                      color="error"
                      onClick={() => handleDelete(address)}
                    >
                      Delete
                    </Button>
                  </Stack>
                </Stack>
              </Paper>
            ))}

            {addresses.length === 0 && (
              <Typography color="text.secondary">
                No addresses found.
              </Typography>
            )}
          </Stack>
        )}
      </Paper>

      <Dialog open={open} onClose={closeDialog} fullWidth maxWidth="sm">
        <DialogTitle>
          {editingAddress ? 'Edit Address' : 'New Address'}
        </DialogTitle>

        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {errorMessage && <Alert severity="error">{errorMessage}</Alert>}

            <TextField
                label="Full Name"
                fullWidth
                value={formData.fullName}
                onChange={(event) =>
                    setFormData((prev) => ({ ...prev, fullName: event.target.value }))
                }
            />

            <TextField
                label="Phone"
                fullWidth
                value={formData.phone}
                onChange={(event) =>
                    setFormData((prev) => ({ ...prev, phone: event.target.value }))
                }
            />

            <TextField
                label="Address Line 1"
                fullWidth
                helperText="Example: 12 Example Street"
                value={formData.addressLine1}
                onChange={(event) =>
                    setFormData((prev) => ({ ...prev, addressLine1: event.target.value }))
                }
            />

            <TextField
                label="Address Line 2"
                fullWidth
                helperText="Example: Apartment, unit, building, floor"
                value={formData.addressLine2}
                onChange={(event) =>
                    setFormData((prev) => ({ ...prev, addressLine2: event.target.value }))
                }
            />

            <TextField
                label="Suburb"
                fullWidth
                value={formData.suburb}
                onChange={(event) =>
                    setFormData((prev) => ({ ...prev, suburb: event.target.value }))
                }
            />

            <TextField
                label="State"
                fullWidth
                value={formData.state}
                onChange={(event) =>
                    setFormData((prev) => ({ ...prev, state: event.target.value }))
                }
            />

            <TextField
                label="Postcode"
                fullWidth
                value={formData.postcode}
                onChange={(event) =>
                    setFormData((prev) => ({ ...prev, postcode: event.target.value }))
                }
            />

            <TextField
                label="Country"
                fullWidth
                value={formData.country}
                onChange={(event) =>
                    setFormData((prev) => ({ ...prev, country: event.target.value }))
                }
            />

            <FormControlLabel
              control={
                <Checkbox
                  checked={formData.defaultFlag}
                  onChange={(event) =>
                    setFormData((prev) => ({
                      ...prev,
                      defaultFlag: event.target.checked,
                    }))
                  }
                />
              }
              label="Set as default address"
            />
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button onClick={closeDialog}>
            Cancel
          </Button>

          <Button
            variant="contained"
            onClick={handleSubmit}
            disabled={createMutation.isPending || updateMutation.isPending}
          >
            {editingAddress ? 'Save Changes' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
    {confirmDialog}
    </>
  )
}