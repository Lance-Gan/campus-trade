import axios from 'axios'

export const request = axios.create({
  baseURL: 'http://localhost:8080',
  withCredentials: true,
})

request.interceptors.response.use(
  (response) => response.data,

  (error) => {
    const status = error.response?.status

    console.error('Request failed:', error)

    if (status === 401) {
      localStorage.removeItem('token')
      localStorage.removeItem('user')

      const currentPath = window.location.pathname

      const alreadyOnLoginPage =
        currentPath === '/login' ||
        currentPath === '/admin/login'

      if (!alreadyOnLoginPage) {
        const loginPath = currentPath.startsWith('/admin')
          ? '/admin/login'
          : '/login'

        window.location.replace(loginPath)
      }
    }

    return Promise.reject(error)
  },
)