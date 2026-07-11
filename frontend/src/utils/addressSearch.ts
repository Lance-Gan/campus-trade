import type { Address } from '../api/addressApi'

export type AddressSearchField =
  | 'USER'
  | 'FULL_NAME'
  | 'PHONE'
  | 'ADDRESS'
  | 'SUBURB'
  | 'STATE'
  | 'POSTCODE'
  | 'COUNTRY'

export const addressSearchOptions: Array<{
  label: string
  value: AddressSearchField
}> = [
  { label: 'User', value: 'USER' },
  { label: 'Receiver', value: 'FULL_NAME' },
  { label: 'Phone', value: 'PHONE' },
  { label: 'Address', value: 'ADDRESS' },
  { label: 'Suburb', value: 'SUBURB' },
  { label: 'State', value: 'STATE' },
  { label: 'Postcode', value: 'POSTCODE' },
  { label: 'Country', value: 'COUNTRY' },
]

export function matchesAddressSearch(
  address: Address,
  field: AddressSearchField,
  keyword: string
) {
  const normalizedKeyword = keyword.trim().toLowerCase()

  if (!normalizedKeyword) {
    return true
  }

  const fieldValue = getAddressSearchValue(address, field)
  return fieldValue.toLowerCase().includes(normalizedKeyword)
}

function getAddressSearchValue(address: Address, field: AddressSearchField) {
  if (field === 'USER') {
    return address.username
  }

  if (field === 'FULL_NAME') {
    return address.fullName
  }

  if (field === 'PHONE') {
    return address.phone
  }

  if (field === 'ADDRESS') {
    return `${address.addressLine1} ${address.addressLine2 || ''}`
  }

  if (field === 'SUBURB') {
    return address.suburb
  }

  if (field === 'STATE') {
    return address.state
  }

  if (field === 'POSTCODE') {
    return address.postcode
  }

  if (field === 'COUNTRY') {
    return address.country
  }

  return ''
}