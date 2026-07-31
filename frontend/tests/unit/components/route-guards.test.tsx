import {
  render,
  screen,
} from '@testing-library/react'
import {
  MemoryRouter,
  Route,
  Routes,
} from 'react-router-dom'
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  isAdmin,
  isLoggedIn,
} from '@/utils/auth'
import RequireAdmin from '@/components/RequireAdmin'
import RequireLogin from '@/components/RequireLogin'

vi.mock('@/utils/auth', () => ({
  isLoggedIn:
    vi.fn(),

  isAdmin:
    vi.fn(),
}))

const mockedIsLoggedIn =
  vi.mocked(isLoggedIn)

const mockedIsAdmin =
  vi.mocked(isAdmin)

function renderRequireLogin() {
  render(
    <MemoryRouter
      initialEntries={[
        '/publish',
      ]}
    >
      <Routes>
        <Route
          path="/login"
          element={
            <div>
              User Login Page
            </div>
          }
        />

        <Route
          path="/publish"
          element={
            <RequireLogin>
              <div>
                Publish Goods Page
              </div>
            </RequireLogin>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}

function renderRequireAdmin() {
  render(
    <MemoryRouter
      initialEntries={[
        '/admin',
      ]}
    >
      <Routes>
        <Route
          path="/"
          element={
            <div>
              Home Page
            </div>
          }
        />

        <Route
          path="/admin/login"
          element={
            <div>
              Admin Login Page
            </div>
          }
        />

        <Route
          path="/admin"
          element={
            <RequireAdmin>
              <div>
                Admin Dashboard
              </div>
            </RequireAdmin>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('RequireLogin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should redirect an anonymous user to login', () => {
    mockedIsLoggedIn
      .mockReturnValue(false)

    renderRequireLogin()

    expect(
      screen.getByText(
        'User Login Page',
      ),
    ).toBeInTheDocument()

    expect(
      screen.queryByText(
        'Publish Goods Page',
      ),
    ).not.toBeInTheDocument()
  })

  it('should render protected content for a logged-in user', () => {
    mockedIsLoggedIn
      .mockReturnValue(true)

    renderRequireLogin()

    expect(
      screen.getByText(
        'Publish Goods Page',
      ),
    ).toBeInTheDocument()
  })
})

describe('RequireAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should redirect an anonymous user to admin login', () => {
    mockedIsLoggedIn
      .mockReturnValue(false)

    mockedIsAdmin
      .mockReturnValue(false)

    renderRequireAdmin()

    expect(
      screen.getByText(
        'Admin Login Page',
      ),
    ).toBeInTheDocument()
  })

  it('should redirect a normal user to home', () => {
    mockedIsLoggedIn
      .mockReturnValue(true)

    mockedIsAdmin
      .mockReturnValue(false)

    renderRequireAdmin()

    expect(
      screen.getByText(
        'Home Page',
      ),
    ).toBeInTheDocument()
  })

  it('should allow an administrator', () => {
    mockedIsLoggedIn
      .mockReturnValue(true)

    mockedIsAdmin
      .mockReturnValue(true)

    renderRequireAdmin()

    expect(
      screen.getByText(
        'Admin Dashboard',
      ),
    ).toBeInTheDocument()
  })
})