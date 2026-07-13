import axios from 'axios'

export const request = axios.create({
  baseURL: 'http://localhost:8080',
  withCredentials: true,
})

request.interceptors.request.use((config) => {
  const token = localStorage.getItem('token')

  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }

  return config
})

request.interceptors.response.use(
  (response) => response.data,
  (error) => {
    console.error('Request failed:', error)
    return Promise.reject(error)
  }
)