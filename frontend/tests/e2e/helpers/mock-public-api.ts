import type {
  Page,
  Route,
} from '@playwright/test'

const TEST_IMAGE =
  'data:image/gif;base64,R0lGODlhAQABAAAAACw='

function success(
  data: unknown,
) {
  return JSON.stringify({
    code: 200,
    message: 'success',
    data,
  })
}

async function fulfillSuccess(
  route: Route,
  data: unknown,
) {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: success(data),
  })
}

export async function mockPublicApi(
  page: Page,
) {
  await page.route(
    '**/*',

    async (route) => {
      const request =
        route.request()

      const url =
        new URL(request.url())

      const path =
        url.pathname

     
      if (!path.startsWith('/api/')) {
        await route.continue()
        return
      }

      if (
        request.method() === 'GET' &&
        path === '/api/categories'
      ) {
        await fulfillSuccess(
          route,
          [
            {
              id: 1,
              name: 'Books',
              sortOrder: 1,
              status: 'ACTIVE',
            },
            {
              id: 2,
              name: 'Electronics',
              sortOrder: 2,
              status: 'ACTIVE',
            },
          ],
        )

        return
      }

      if (
        request.method() === 'GET' &&
        path === '/api/notices'
      ) {
        await fulfillSuccess(
          route,
          [
            {
              id: 1,
              title:
                'Safe Campus Trading',
              content:
                'Meet in a safe public location.',
              status:
                'ACTIVE',
              createdAt:
                '2026-07-29T10:00:00',
              updatedAt:
                '2026-07-29T10:00:00',
            },
          ],
        )

        return
      }

      if (
        request.method() === 'GET' &&
        path === '/api/banners'
      ) {
        await fulfillSuccess(
          route,
          [
            {
              id: 1,
              title: 'CampusTrade',
              imageUrl: TEST_IMAGE,
              linkUrl: '',
              sortOrder: 1,
              status: 'ACTIVE',
              createdAt:
                '2026-07-29T10:00:00',
              updatedAt:
                '2026-07-29T10:00:00',
            },
          ],
        )

        return
      }

      if (
        request.method() === 'GET' &&
        path === '/api/goods/latest'
      ) {
        await fulfillSuccess(
          route,
          [
            {
              id: 10,
              sellerId: 2,
              sellerName: 'Bob',
              categoryId: 2,
              categoryName:
                'Electronics',
              title:
                'Mechanical Keyboard',
              description:
                'Used for one semester.',
              price: 50,
              mainImage: TEST_IMAGE,
              status: 'ON_SALE',
              viewCount: 12,
              collectCount: 3,
              sellerHidden: false,
              createdAt:
                '2026-07-29T10:00:00',
              updatedAt:
                '2026-07-29T10:00:00',
            },
          ],
        )

        return
      }

      if (
        request.method() === 'GET' &&
        path.includes('unread-count')
      ) {
        await fulfillSuccess(
          route,
          0,
        )

        return
      }

      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 404,
          message:
            `No Playwright mock for ${request.method()} ${path}`,
          data: null,
        }),
      })
    },
  )
}