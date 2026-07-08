import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { isAdmin, isLoggedIn } from '../utils/auth'

type RequireAdminProps = {
  children: ReactNode
}

export default function RequireAdmin({ children }: RequireAdminProps) {
  const location = useLocation()

  if (!isLoggedIn()) {
    return <Navigate to="/admin/login" state={{ from: location }} replace />
  }

  if (!isAdmin()) {
    return <Navigate to="/" replace />
  }

  return children
}