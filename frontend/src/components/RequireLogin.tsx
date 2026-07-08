import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { isLoggedIn } from '../utils/auth'

type RequireLoginProps = {
  children: ReactNode
}

export default function RequireLogin({ children }: RequireLoginProps) {
  const location = useLocation()

  if (!isLoggedIn()) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  return children
}