import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import HomePage from './pages/user/HomePage'
import LoginPage from './pages/user/LoginPage'
import RegisterPage from './pages/user/RegisterPage'
import AdminLoginPage from './pages/admin/AdminLoginPage'
import AdminHomePage from './pages/admin/AdminHomePage'
import { isAdmin, isLoggedIn } from './utils/auth'

function RequireLogin({ children }: { children: React.ReactNode }) {
  if (!isLoggedIn()) {
    return <Navigate to="/login" replace />
  }

  return children
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  if (!isLoggedIn() || !isAdmin()) {
    return <Navigate to="/admin/login" replace />
  }

  return children
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />

        <Route path="/login" element={<LoginPage />} />

        <Route path="/register" element={<RegisterPage />} />

        <Route path="/admin/login" element={<AdminLoginPage />} />

        <Route
          path="/admin"
          element={
            <RequireAdmin>
              <AdminHomePage />
            </RequireAdmin>
          }
        />

        <Route
          path="/profile"
          element={
            <RequireLogin>
              <div>The personal center will be done later</div>
            </RequireLogin>
          }
        />
      </Routes>
    </BrowserRouter>
  )
}