import {
  expect,
  test,
} from '@playwright/test'
import {
  mockPublicApi,
} from './helpers/mock-public-api'

test.beforeEach(
  async ({
    page,
  }) => {
    await mockPublicApi(
      page,
    )
  },
)

test(
  'home page should load public data',
  async ({
    page,
  }) => {
    await page.goto('/')

    await expect(
      page.getByText(
        'CampusTrade',
        {
          exact: false,
        },
      ).first(),
    ).toBeVisible()

    await expect(
      page.getByText(
        'Books',
      ),
    ).toBeVisible()

    await expect(
      page.getByText(
        'Electronics',
      ),
    ).toBeVisible()

    await expect(
      page.getByText(
        'Mechanical Keyboard',
      ),
    ).toBeVisible()
  },
)

test(
  'anonymous user should be redirected from the publish page',
  async ({
    page,
  }) => {
    await page.goto(
      '/publish',
    )

    await expect(
      page,
    ).toHaveURL(
      /\/login$/,
    )

    await expect(
      page.getByRole(
        'heading',
        {
          name:
            /user login/i,
        },
      ),
    ).toBeVisible()
  },
)

test(
  'anonymous user should be redirected from the admin dashboard',
  async ({
    page,
  }) => {
    await page.goto(
      '/admin',
    )

    await expect(
      page,
    ).toHaveURL(
      /\/admin\/login$/,
    )

    await expect(
      page.getByRole(
        'heading',
        {
          name:
            /admin login/i,
        },
      ),
    ).toBeVisible()
  },
)

test(
  'an unknown route should return to home',
  async ({
    page,
  }) => {
    await page.goto(
      '/this-route-does-not-exist',
    )

    await expect(
      page,
    ).toHaveURL(
      /\/$/,
    )
  },
)