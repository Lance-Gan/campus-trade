import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import {
  render,
  type RenderOptions,
} from '@testing-library/react'
import {
  MemoryRouter,
} from 'react-router-dom'
import type {
  PropsWithChildren,
  ReactElement,
} from 'react'

type CustomRenderOptions =
  Omit<RenderOptions, 'wrapper'> & {
    route?: string
  }

export function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },

      mutations: {
        retry: false,
      },
    },
  })
}

export function renderWithProviders(
  ui: ReactElement,
  {
    route = '/',
    ...renderOptions
  }: CustomRenderOptions = {},
) {
  const queryClient =
    createTestQueryClient()

  function Wrapper({
    children,
  }: PropsWithChildren) {
    return (
      <QueryClientProvider
        client={queryClient}
      >
        <MemoryRouter
          initialEntries={[route]}
        >
          {children}
        </MemoryRouter>
      </QueryClientProvider>
    )
  }

  return {
    queryClient,

    ...render(ui, {
      wrapper: Wrapper,
      ...renderOptions,
    }),
  }
}