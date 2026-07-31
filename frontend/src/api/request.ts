import axios from 'axios'

const apiBaseUrl =
  import.meta.env.VITE_API_BASE_URL?.trim() || ''

export const request = axios.create({
  baseURL: apiBaseUrl,
  withCredentials: true,
  timeout: 15000,
})

request.interceptors.response.use(
  (response) => response.data,
  (error) => {
    const status = error.response?.status
    const path = window.location.pathname

    const isAuthPage =
      path === '/login' ||
      path === '/register' ||
      path === '/admin/login'

    if (
      (status === 401 || status === 403) &&
      !isAuthPage
    ) {
      localStorage.removeItem('token')
      localStorage.removeItem('user')

      window.location.href =
        path.startsWith('/admin')
          ? '/admin/login'
          : '/login'
    }

    return Promise.reject(error)
  },
)