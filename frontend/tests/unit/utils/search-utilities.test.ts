import {
  describe,
  expect,
  it,
} from 'vitest'
import type {
  Address,
} from '@/api/addressApi'
import type {
  Order,
} from '@/api/orderApi'
import {
  matchesAddressSearch,
} from '@/utils/addressSearch'
import {
  matchesOrderSearch,
} from '@/utils/orderSearch'

const order: Order = {
  id: 1,
  orderNo: 'CT202607290001',

  goodsId: 10,
  goodsTitle: 'Mechanical Keyboard',
  goodsImage: 'https://example.com/keyboard.jpg',

  buyerId: 100,
  buyerName: 'Alice',

  sellerId: 200,
  sellerName: 'Bob',

  addressId: 300,
  amount: 89.5,
  status: 'WAIT_SELLER_CONFIRM',

  receiverName: 'Alice Smith',
  receiverPhone: '0412345678',
  receiverAddress:
    '10 Swanston Street, Melbourne VIC 3000, Australia',

  buyerHidden: false,
  sellerHidden: false,

  createdAt: '2026-07-29T10:00:00',
  updatedAt: '2026-07-29T10:00:00',
}

const address = {
  username:
    'alice',

  fullName:
    'Alice Smith',

  phone:
    '0412345678',

  addressLine1:
    '10 Swanston Street',

  addressLine2:
    'Apartment 8',

  suburb:
    'Melbourne',

  state:
    'VIC',

  postcode:
    '3000',

  country:
    'Australia',
} as Address

describe('matchesOrderSearch', () => {
  it('should match an empty keyword', () => {
    expect(
      matchesOrderSearch(
        order,
        'ORDER_NO',
        '',
      ),
    ).toBe(true)
  })

  it('should search by order number', () => {
    expect(
      matchesOrderSearch(
        order,
        'ORDER_NO',
        '7290001',
      ),
    ).toBe(true)
  })

  it('should search goods case-insensitively', () => {
    expect(
      matchesOrderSearch(
        order,
        'GOODS',
        'keyboard',
      ),
    ).toBe(true)
  })

  it('should search by buyer', () => {
    expect(
      matchesOrderSearch(
        order,
        'BUYER',
        'alice',
      ),
    ).toBe(true)
  })

  it('should search by seller', () => {
    expect(
      matchesOrderSearch(
        order,
        'SELLER',
        'bob',
      ),
    ).toBe(true)
  })

  it('should search by price', () => {
    expect(
      matchesOrderSearch(
        order,
        'PRICE',
        '89.5',
      ),
    ).toBe(true)
  })

  it('should reject a non-matching keyword', () => {
    expect(
      matchesOrderSearch(
        order,
        'GOODS',
        'textbook',
      ),
    ).toBe(false)
  })
})

describe('matchesAddressSearch', () => {
  it('should search by username', () => {
    expect(
      matchesAddressSearch(
        address,
        'USER',
        'alice',
      ),
    ).toBe(true)
  })

  it('should search by full name', () => {
    expect(
      matchesAddressSearch(
        address,
        'FULL_NAME',
        'smith',
      ),
    ).toBe(true)
  })

  it('should search across both address lines', () => {
    expect(
      matchesAddressSearch(
        address,
        'ADDRESS',
        'apartment 8',
      ),
    ).toBe(true)
  })

  it('should search by suburb', () => {
    expect(
      matchesAddressSearch(
        address,
        'SUBURB',
        'melbourne',
      ),
    ).toBe(true)
  })

  it('should search by postcode', () => {
    expect(
      matchesAddressSearch(
        address,
        'POSTCODE',
        '3000',
      ),
    ).toBe(true)
  })

  it('should reject a non-matching state', () => {
    expect(
      matchesAddressSearch(
        address,
        'STATE',
        'NSW',
      ),
    ).toBe(false)
  })
})