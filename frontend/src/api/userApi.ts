import { request } from './request'
import {
  unwrapResult,
  type Result,
} from './result'

export type UserProfile = {
  id: number
  username: string
  nickname: string
  avatar: string
  phone: string
  email: string
  status: 'ACTIVE' | 'DISABLED'
  createdAt: string
  updatedAt: string
}

export type UserProfileFormData = {
  nickname: string
  phone: string
  email: string
}

export type UserAvatarUpdateData = {
  avatar: string
}

export async function getMyProfile() {
  const result = await request.get< unknown, Result<UserProfile>>('/api/users/me')

  return unwrapResult(result)
}

export async function updateMyProfile(data: UserProfileFormData,) {
  const result = await request.put< unknown, Result<UserProfile>>(  '/api/users/me', data,) 
  return unwrapResult(result)
}

export async function updateMyAvatar( data: UserAvatarUpdateData,) {
  const result = await request.put<unknown, Result<UserProfile>>( '/api/users/me/avatar', data,)
  return unwrapResult(result)
}