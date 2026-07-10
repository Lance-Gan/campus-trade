import { zodResolver } from '@hookform/resolvers/zod'
import {
  Alert,
  Box,
  Button,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { getCategories } from '../../api/categoryApi'
import { createGoods, type GoodsFormData } from '../../api/goodsApi'
import { getErrorMessage } from '../../api/result'
import { goodsSchema, type GoodsFormValues } from '../../schemas/goodsSchemas'

const defaultValues: GoodsFormValues = {
  categoryId: 0,
  title: '',
  description: '',
  price: 0,
  mainImage: '',
}

export default function PublishGoodsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting }
  } = useForm<GoodsFormValues>({
    resolver: zodResolver(goodsSchema),
    defaultValues,
  })

  const mainImage = useWatch({control, name: 'mainImage',})

  const {
    data: categoryResult,
    isLoading: isCategoryLoading,
    error: categoryError,
  } = useQuery({
    queryKey: ['categories'],
    queryFn: getCategories,
  })

  const categories = categoryResult?.data ?? []

  const mutation = useMutation({
    mutationFn: createGoods,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['goods'] })
      queryClient.invalidateQueries({ queryKey: ['latestGoods'] })
      queryClient.invalidateQueries({ queryKey: ['myGoods'] })
      navigate('/user/goods')
    },
  })

  const onSubmit = (values: GoodsFormValues) => {
    const payload: GoodsFormData = {
      categoryId: values.categoryId,
      title: values.title.trim(),
      description: values.description?.trim() || '',
      price: Number(values.price),
      mainImage: values.mainImage?.trim() || '',
    }

    mutation.mutate(payload)
  }

  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 4 }}>
        <Typography variant="h4" sx={{ fontWeight: 'bold' }} gutterBottom>
          Publish Goods
        </Typography>

        <Typography color="text.secondary">
          Create a second-hand goods listing. New listings may need admin review before appearing publicly.
        </Typography>
      </Paper>

      <Paper sx={{ p: 4 }}>
        {categoryError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            Failed to load categories.
          </Alert>
        )}

        {mutation.error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {getErrorMessage(mutation.error)}
          </Alert>
        )}

        <Box component="form" onSubmit={handleSubmit(onSubmit)}>
          <Stack spacing={3}>
            <Controller
              name="categoryId"
              control={control}
              render={({ field }) => (
                <TextField
                  select
                  label="Category"
                  fullWidth
                  disabled={isCategoryLoading}
                  value={field.value}
                  error={Boolean(errors.categoryId)}
                  helperText={errors.categoryId?.message}
                  onChange={(event) => field.onChange(Number(event.target.value))}
                >
                  <MenuItem value={0}>Select a category</MenuItem>

                  {categories.map((category) => (
                    <MenuItem key={category.id} value={category.id}>
                      {category.name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />

            <TextField
              label="Title"
              fullWidth
              error={Boolean(errors.title)}
              helperText={errors.title?.message}
              {...register('title')}
            />

            <TextField
              label="Price"
              type="number"
              fullWidth
              slotProps={{ htmlInput: { min: 0.01, step: 0.01,},}}
              error={Boolean(errors.price)}
              helperText={errors.price?.message}
              {...register('price', { valueAsNumber: true })}
            />

            <TextField
              label="Main Image URL"
              fullWidth
              error={Boolean(errors.mainImage)}
              helperText={
                errors.mainImage?.message ||
                'Example: https://placehold.co/600x400?text=Used+Book'
              }
              {...register('mainImage')}
            />

            {mainImage && (
              <Box
                component="img"
                src={mainImage}
                alt="Goods preview"
                sx={{
                  width: '100%',
                  maxWidth: 480,
                  height: 260,
                  objectFit: 'cover',
                  borderRadius: 2,
                  border: '1px solid #ddd',
                }}
              />
            )}

            <TextField
              label="Description"
              fullWidth
              multiline
              minRows={6}
              error={Boolean(errors.description)}
              helperText={errors.description?.message}
              {...register('description')}
            />

            <Stack direction="row" spacing={2}>
              <Button
                type="submit"
                variant="contained"
                size="large"
                disabled={isSubmitting || mutation.isPending}
              >
                {mutation.isPending ? 'Publishing...' : 'Publish'}
              </Button>

              <Button
                variant="outlined"
                size="large"
                onClick={() => navigate('/goods')}
              >
                Cancel
              </Button>
            </Stack>
          </Stack>
        </Box>
      </Paper>
    </Stack>
  )
}