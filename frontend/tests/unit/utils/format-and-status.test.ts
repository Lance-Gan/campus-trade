import {
  describe,
  expect,
  it,
} from 'vitest'
import {
  formatDateTime,
} from '@/utils/format'
import {
  getGoodsStatusColor,
} from '@/utils/goodsStatus'
import {
  getOrderStatusColor,
} from '@/utils/orderStatus'
import {
  getUnreadLabel,
  hasUnread,
} from '@/utils/unread'

describe('formatDateTime', () => {
  it('should format an ISO date', () => {
    expect(
      formatDateTime(
        '2026-07-07T20:55:05',
      ),
    ).toBe(
      '2026-07-07 20:55',
    )
  })

  it('should return a dash for an empty value', () => {
    expect(
      formatDateTime(''),
    ).toBe('-')
  })
})

describe('getGoodsStatusColor', () => {
  it.each([
    ['ON_SALE', 'success'],
    ['PENDING', 'warning'],
    ['RESERVED', 'warning'],
    ['SOLD', 'info'],
    ['REJECTED', 'error'],
    ['ADMIN_REMOVED', 'error'],
    ['DELETED', 'error'],
    ['OFF_SHELF', 'default'],
  ] as const)(
    'should map %s to %s',
    (
      status,
      expectedColor,
    ) => {
      expect(
        getGoodsStatusColor(
          status,
        ),
      ).toBe(
        expectedColor,
      )
    },
  )

  it('should return default for a missing status', () => {
    expect(
      getGoodsStatusColor(null),
    ).toBe('default')
  })
})

describe('getOrderStatusColor', () => {
  it.each([
    [
      'WAIT_SELLER_CONFIRM',
      'warning',
    ],
    [
      'WAIT_DELIVERY',
      'info',
    ],
    [
      'WAIT_RECEIVE',
      'warning',
    ],
    [
      'FINISHED',
      'success',
    ],
    [
      'CANCELLED',
      'error',
    ],
  ] as const)(
    'should map %s to %s',
    (
      status,
      expectedColor,
    ) => {
      expect(
        getOrderStatusColor(
          status,
        ),
      ).toBe(
        expectedColor,
      )
    },
  )
})

describe('unread helpers', () => {
  it('should detect unread messages', () => {
    expect(hasUnread(3))
      .toBe(true)

    expect(hasUnread(0))
      .toBe(false)
  })

  it('should limit the label to 99+', () => {
    expect(getUnreadLabel(0))
      .toBe('')

    expect(getUnreadLabel(8))
      .toBe('8')

    expect(getUnreadLabel(100))
      .toBe('99+')
  })
})