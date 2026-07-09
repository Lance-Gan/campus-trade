import { z } from 'zod'

export const goodsSchema = z.object({
  categoryId: z
    .number({
      message: 'Category is required.',
    })
    .min(1, 'Category is required.'),
  title: z
    .string()
    .min(1, 'Title is required.')
    .max(120, 'Title must not exceed 120 characters.'),
  description: z.string().optional(),
  price: z
    .number({
      message: 'Price is required.',
    })
    .min(0.01, 'Price must be greater than 0.'),
  mainImage: z
    .string()
    .max(500, 'Main image URL must not exceed 500 characters.')
    .optional()
    .or(z.literal('')),
})

export type GoodsFormValues = z.infer<typeof goodsSchema>