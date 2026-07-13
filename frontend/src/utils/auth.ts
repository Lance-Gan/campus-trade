import type { LoginResponse } from '../api/authApi'

const TOKEN_KEY = 'token'
const ROLE_KEY = 'role'
const USER_KEY = 'user'

export function saveLoginInfo(data: LoginResponse) {
  localStorage.setItem(TOKEN_KEY, data.token)
  localStorage.setItem(ROLE_KEY, data.role)
  localStorage.setItem(USER_KEY, JSON.stringify(data))
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY)
}

export function getRole() {
  return localStorage.getItem(ROLE_KEY)
}

export function getUser() {
  const user = localStorage.getItem(USER_KEY)
  return user ? JSON.parse(user) : null
}

export function clearLoginInfo() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(ROLE_KEY)
  localStorage.removeItem(USER_KEY)
}

export function isLoggedIn() {
  return getUser() !== null
}

export function isAdmin() {
  return getRole() === 'ADMIN'
}

export function isUser() {
  return getUser()?.role === 'USER'
}