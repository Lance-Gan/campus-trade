import type { Order } from '../api/orderApi'

export type OrderSearchField =
  | 'ORDER_NO'
  | 'GOODS'
  | 'BUYER'
  | 'SELLER'
  | 'PRICE'

export const orderSearchOptions: Array<{
  label: string
  value: OrderSearchField
}> = [
  { label: 'Order No', value: 'ORDER_NO' },
  { label: 'Goods', value: 'GOODS' },
  { label: 'Buyer', value: 'BUYER' },
  { label: 'Seller', value: 'SELLER' },
  { label: 'Price', value: 'PRICE' },
]

export function matchesOrderSearch(
  order: Order,
  field: OrderSearchField,
  keyword: string
) {
  const normalizedKeyword = keyword.trim().toLowerCase()

  if (!normalizedKeyword) {
    return true
  }

  const fieldValue = getOrderSearchValue(order, field)
  return fieldValue.toLowerCase().includes(normalizedKeyword)
}

function getOrderSearchValue(order: Order, field: OrderSearchField) {
  if (field === 'ORDER_NO') {
    return order.orderNo
  }

  if (field === 'GOODS') {
    return order.goodsTitle
  }

  if (field === 'BUYER') {
    return order.buyerName
  }

  if (field === 'SELLER') {
    return order.sellerName
  }

  if (field === 'PRICE') {
    return String(order.amount)
  }

  return ''
}