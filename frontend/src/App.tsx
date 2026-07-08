import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import RequireAdmin from './components/RequireAdmin'
import RequireLogin from './components/RequireLogin'
import AdminLayout from './layouts/AdminLayout'
import UserLayout from './layouts/UserLayout'
import PlaceholderPage from './pages/common/PlaceholderPage'
import AdminDashboardPage from './pages/admin/AdminDashboardPage'
import AdminLoginPage from './pages/admin/AdminLoginPage'
import HomePage from './pages/user/HomePage'
import LoginPage from './pages/user/LoginPage'
import RegisterPage from './pages/user/RegisterPage'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<UserLayout />}>
          <Route path="/" element={<HomePage />} />

          <Route
            path="/goods"
            element={
              <PlaceholderPage
                title="Goods"
                description="Goods list and search filters will be implemented in the goods stage."
              />
            }
          />

          <Route
            path="/goods/:id"
            element={
              <PlaceholderPage
                title="Goods Detail"
                description="Goods detail, seller information, favorite action, and order action will be implemented later."
              />
            }
          />

          <Route
            path="/publish"
            element={
              <RequireLogin>
                <PlaceholderPage
                  title="Publish Goods"
                  description="Goods publishing and image upload will be implemented later."
                />
              </RequireLogin>
            }
          />

          <Route
            path="/user/profile"
            element={
              <RequireLogin>
                <PlaceholderPage
                  title="Profile"
                  description="User profile editing will be implemented later."
                />
              </RequireLogin>
            }
          />

          <Route
            path="/user/password"
            element={
              <RequireLogin>
                <PlaceholderPage
                  title="Change Password"
                  description="Password update will be implemented later."
                />
              </RequireLogin>
            }
          />

          <Route
            path="/user/goods"
            element={
              <RequireLogin>
                <PlaceholderPage
                  title="My Goods"
                  description="User published goods will be implemented later."
                />
              </RequireLogin>
            }
          />

          <Route
            path="/user/collects"
            element={
              <RequireLogin>
                <PlaceholderPage
                  title="My Collects"
                  description="Favorite goods will be implemented later."
                />
              </RequireLogin>
            }
          />

          <Route
            path="/user/addresses"
            element={
              <RequireLogin>
                <PlaceholderPage
                  title="My Addresses"
                  description="Address management will be implemented later."
                />
              </RequireLogin>
            }
          />

          <Route
            path="/user/orders/buy"
            element={
              <RequireLogin>
                <PlaceholderPage
                  title="Bought Orders"
                  description="Buyer order list will be implemented later."
                />
              </RequireLogin>
            }
          />

          <Route
            path="/user/orders/sell"
            element={
              <RequireLogin>
                <PlaceholderPage
                  title="Sold Orders"
                  description="Seller order list will be implemented later."
                />
              </RequireLogin>
            }
          />

          <Route
            path="/chat"
            element={
              <RequireLogin>
                <PlaceholderPage
                  title="Chat"
                  description="Realtime chat will be implemented later with WebSocket."
                />
              </RequireLogin>
            }
          />

          <Route
            path="/notices/:id"
            element={
              <PlaceholderPage
                title="Notice Detail"
                description="Notice detail will be implemented later."
              />
            }
          />
        </Route>

        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/admin/login" element={<AdminLoginPage />} />

        <Route
          path="/admin"
          element={
            <RequireAdmin>
              <AdminLayout />
            </RequireAdmin>
          }
        >
          <Route index element={<AdminDashboardPage />} />

          <Route
            path="users"
            element={
              <PlaceholderPage
                title="User Management"
                description="Admin user management will be implemented later."
              />
            }
          />

          <Route
            path="admins"
            element={
              <PlaceholderPage
                title="Admin Management"
                description="Admin account management will be implemented later."
              />
            }
          />

          <Route
            path="notices"
            element={
              <PlaceholderPage
                title="Notice Management"
                description="Notice CRUD will be implemented later."
              />
            }
          />

          <Route
            path="banners"
            element={
              <PlaceholderPage
                title="Banner Management"
                description="Banner CRUD and image upload will be implemented later."
              />
            }
          />

          <Route
            path="categories"
            element={
              <PlaceholderPage
                title="Category Management"
                description="Category CRUD will be implemented later."
              />
            }
          />

          <Route
            path="goods"
            element={
              <PlaceholderPage
                title="Goods Management"
                description="Goods review and status management will be implemented later."
              />
            }
          />

          <Route
            path="collects"
            element={
              <PlaceholderPage
                title="Collect Management"
                description="Collect records will be implemented later."
              />
            }
          />

          <Route
            path="addresses"
            element={
              <PlaceholderPage
                title="Address Management"
                description="Address records will be implemented later."
              />
            }
          />

          <Route
            path="orders"
            element={
              <PlaceholderPage
                title="Order Management"
                description="Order management will be implemented later."
              />
            }
          />

          <Route
            path="chats"
            element={
              <PlaceholderPage
                title="Chat Management"
                description="Chat records will be implemented later."
              />
            }
          />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}