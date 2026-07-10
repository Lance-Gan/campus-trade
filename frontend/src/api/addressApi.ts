import { request } from './request'
import { unwrapResult, type Result } from './result'

export type Address = {
  id: number
  userId: number
  username: string
  fullName: string
  phone: string
  addressLine1: string
  addressLine2: string
  suburb: string
  state: string
  postcode: string
  country: string
  defaultFlag: boolean
  createdAt: string
  updatedAt: string
}

export type AddressFormData = {
  fullName: string
  phone: string
  addressLine1: string
  addressLine2: string
  suburb: string
  state: string
  postcode: string
  country: string
  defaultFlag: boolean
}

export async function getMyAddresses() {
  const result = await request.get<unknown, Result<Address[]>>('/api/addresses/my')
  return unwrapResult(result)
}

export async function createAddress(data: AddressFormData) {
  const result = await request.post<unknown, Result<Address>>('/api/addresses', data)
  return unwrapResult(result)
}

export async function updateAddress(id: number, data: AddressFormData) {
  const result = await request.put<unknown, Result<Address>>(`/api/addresses/${id}`, data)
  return unwrapResult(result)
}

export async function deleteAddress(id: number) {
  const result = await request.delete<unknown, Result<null>>(`/api/addresses/${id}`)
  return unwrapResult(result)
}

export async function setDefaultAddress(id: number) {
  const result = await request.put<unknown, Result<Address>>(`/api/addresses/${id}/default`)
  return unwrapResult(result)
}

export async function getAdminAddresses() {
  const result = await request.get<unknown, Result<Address[]>>('/api/admin/addresses')
  return unwrapResult(result)
}