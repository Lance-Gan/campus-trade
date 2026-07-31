import {
  describe,
  expect,
  it,
} from 'vitest'
import {
  goodsSchema,
} from '@/schemas/goodsSchemas'

const validGoods = {
  categoryId: 1,

  title:
    'Mechanical Keyboard',

  description:
    'Used for one semester.',

  price:
    50,

  mainImage:
    '',
}

describe('goodsSchema', () => {
  it('should accept valid goods data', () => {
    const result =
      goodsSchema.safeParse(
        validGoods,
      )

    expect(
      result.success,
    ).toBe(true)
  })

  it('should reject a missing category', () => {
    const result =
      goodsSchema.safeParse({
        ...validGoods,
        categoryId: 0,
      })

    expect(
      result.success,
    ).toBe(false)

    if (!result.success) {
      expect(
        result.error
          .flatten()
          .fieldErrors
          .categoryId,
      ).toContain(
        'Category is required.',
      )
    }
  })

  it('should reject a blank title', () => {
    const result =
      goodsSchema.safeParse({
        ...validGoods,
        title: '',
      })

    expect(
      result.success,
    ).toBe(false)

    if (!result.success) {
      expect(
        result.error
          .flatten()
          .fieldErrors
          .title,
      ).toContain(
        'Title is required.',
      )
    }
  })

  it('should reject a zero price', () => {
    const result =
      goodsSchema.safeParse({
        ...validGoods,
        price: 0,
      })

    expect(
      result.success,
    ).toBe(false)

    if (!result.success) {
      expect(
        result.error
          .flatten()
          .fieldErrors
          .price,
      ).toContain(
        'Price must be greater than 0.',
      )
    }
  })

  it('should reject a title longer than 120 characters', () => {
    const result =
      goodsSchema.safeParse({
        ...validGoods,
        title:
          'A'.repeat(121),
      })

    expect(
      result.success,
    ).toBe(false)
  })

  it('should allow an empty optional image URL', () => {
    const result =
      goodsSchema.safeParse({
        ...validGoods,
        mainImage: '',
      })

    expect(
      result.success,
    ).toBe(true)
  })
})