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
import AdminCategoryPage from './pages/admin/AdminCategoryPage'
import AdminNoticePage from './pages/admin/AdminNoticePage'
import NoticeDetailPage from './pages/user/NoticeDetailPage'
import AdminBannerPage from './pages/admin/AdminBannerPage'
import GoodsListPage from './pages/user/GoodsListPage'
import GoodsDetailPage from './pages/user/GoodsDetailPage'
import PublishGoodsPage from './pages/user/PublishGoodsPage'
import MyGoodsPage from './pages/user/MyGoodsPage'
import AdminGoodsPage from './pages/admin/AdminGoodsPage'
import MyCollectsPage from './pages/user/MyCollectsPage'
import AdminCollectPage from './pages/admin/AdminCollectPage'
import MyAddressesPage from './pages/user/MyAddressesPage'
import AdminAddressPage from './pages/admin/AdminAddressPage'
import MyGoodsDetailPage from './pages/user/MyGoodsDetailPage'
import AdminGoodsDetailPage from './pages/admin/AdminGoodsDetailPage'
import ProfilePage from './pages/user/ProfilePage'
import OrderConfirmPage from './pages/user/OrderConfirmPage'
import BuyOrdersPage from './pages/user/BuyOrdersPage'
import SellOrdersPage from './pages/user/SellOrdersPage'
import AdminOrderPage from './pages/admin/AdminOrderPage'
import OrderDetailPage from './pages/user/OrderDetailPage'
import AdminOrderDetailPage from './pages/admin/AdminOrderDetailPage'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<UserLayout />}>
          <Route path="/" element={<HomePage />} />

          <Route path="/goods" element={<GoodsListPage />} />

          <Route path="/goods/:id" element={<GoodsDetailPage />} />

          <Route path="/publish" element={
            <RequireLogin> 
              <PublishGoodsPage /> 
            </RequireLogin>
            }
          />

          <Route
            path="user/profile"
            element={
              <RequireLogin>
                <ProfilePage />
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
                <MyGoodsPage />
              </RequireLogin>
            }
          />

          <Route
            path="/user/goods/:id"
            element={
              <RequireLogin>
                <MyGoodsDetailPage />
              </RequireLogin>
            }
          />

          <Route
            path="/user/collects"
            element={
              <RequireLogin>
                <MyCollectsPage />
              </RequireLogin>
            }
          />

          <Route
            path="/user/addresses"
            element={
              <RequireLogin>
                <MyAddressesPage />
              </RequireLogin>
            }
          />

          <Route
            path="/orders/confirm/:goodsId"
            element={
              <RequireLogin>
                <OrderConfirmPage />
              </RequireLogin>
            }
          />

          <Route
            path="/user/orders/buy"
            element={
              <RequireLogin>
                <BuyOrdersPage />
              </RequireLogin>
            }
          />

          <Route
            path="/user/orders/sell"
            element={
              <RequireLogin>
                <SellOrdersPage />
              </RequireLogin>
            }
          />

          <Route
            path="/user/orders/:id"
            element={
              <RequireLogin>
                <OrderDetailPage />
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

          <Route path="/notices/:id" element={<NoticeDetailPage />} />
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

          <Route path="notices" element={<AdminNoticePage />} />

          <Route path="banners" element={<AdminBannerPage />} />

          <Route path="categories" element={<AdminCategoryPage />} />

          <Route path="goods" element={<AdminGoodsPage />} />

          <Route path="goods/:id" element={<AdminGoodsDetailPage />} />

          <Route path="collects" element={<AdminCollectPage />} />

          <Route path="addresses" element={<AdminAddressPage />} />

          <Route path="orders" element={<AdminOrderPage />} />
          
          <Route path="orders/:id" element={<AdminOrderDetailPage />} />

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