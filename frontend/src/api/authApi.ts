import { request } from './request'
import { unwrapResult } from './result'

export type Role = 'USER' | 'ADMIN'

export type LoginRequest = {
  username: string
  password: string
}

export type RegisterRequest = {
  username: string
  password: string
  nickname?: string
}

export type LoginResponse = {
  token: string
  role: Role
  userId: number
  username: string
  nickname: string
}

export type MeResponse = {
  userId: number
  username: string
  nickname: string
  role: Role
}

export type Result<T> = {
  code: number
  message: string
  data: T
}

export function registerUser(data: RegisterRequest) {
  return request.post<unknown, Result<LoginResponse>>('/api/auth/user/register', data)
}

export function loginUser(data: LoginRequest) {
  return request.post<unknown, Result<LoginResponse>>('/api/auth/user/login', data)
}

export function loginAdmin(data: LoginRequest) {
  return request.post<unknown, Result<LoginResponse>>('/api/auth/admin/login', data)
}

export function getMe() {
  return request.get<unknown, Result<MeResponse>>('/api/auth/me')
}

export async function logoutApi() {
  const result = await request.post<unknown, Result<null>>('/api/auth/logout')
  return unwrapResult(result)
}