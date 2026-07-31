import {
  expect,
  test,
} from '@playwright/test'
import {
  mockPublicApi,
} from './helpers/mock-public-api'

test.use({
  viewport: {
    width: 390,
    height: 844,
  },
})

test(
  'home page should remain usable on mobile',
  async ({
    page,
  }) => {
    await mockPublicApi(
      page,
    )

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
        'Mechanical Keyboard',
      ),
    ).toBeVisible()

    await expect(
      page.locator('body'),
    ).not.toHaveCSS(
      'overflow-x',
      'scroll',
    )
  },
)