import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './api'
import { App } from './app'
import './styles.css'
import './exchange.css'

// Keep history and interactive route content on the same update priority.
createRoot(document.querySelector('#root')!).render(<QueryClientProvider client={queryClient}><BrowserRouter useTransitions={false}><App /></BrowserRouter></QueryClientProvider>)
