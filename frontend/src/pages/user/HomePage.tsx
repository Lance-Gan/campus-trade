import { useQuery } from '@tanstack/react-query'
import { Box, Button, Chip, Paper, Stack, Typography } from '@mui/material'
import { useNavigate } from 'react-router-dom'
import { getCategories } from '../../api/categoryApi'
import { isLoggedIn } from '../../utils/auth'
import { getNotices } from '../../api/noticeApi'
import { getBanners } from '../../api/bannerApi'
import HomeBannerCarousel from '../../components/HomeBannerCarousel'
import { getLatestGoods } from '../../api/goodsApi'
import { formatDateTime } from '../../utils/format'

export default function HomePage() {
  const navigate = useNavigate()

  const { data, isLoading, error } = useQuery({
    queryKey: ['categories'],
    queryFn: getCategories,
  })

  const categories = data?.data ?? []

  const handlePublishClick = () => {
    if (isLoggedIn()) {
      navigate('/publish')
      return
    }

    navigate('/login')
  }

  const { data: noticeData } = useQuery({
    queryKey: ['notices'],
    queryFn: getNotices,
  })

  const notices = noticeData ?? []

  const { data: bannerData } = useQuery({
    queryKey: ['banners'],
    queryFn: getBanners,
  })

  const banners = bannerData ?? []

  const { data: latestGoods } = useQuery({
    queryKey: ['latestGoods'],
    queryFn: getLatestGoods,
  })

  return (
    <Stack spacing={3}>
      <HomeBannerCarousel banners={banners} />
      <Paper sx={{ p: 4 }}>
        <Typography variant="h3" component="h1" sx={{ fontWeight: 'bold' }} gutterBottom>
          CampusTrade Marketplace
        </Typography>

        <Typography color="text.secondary" sx={{ mb: 3 }}>
          A student-focused second-hand trading platform for campus life.
        </Typography>

        <Stack direction="row" spacing={2}>
          <Button variant="contained" size="large" onClick={() => navigate('/goods')}>
            Browse Goods
          </Button>

          <Button variant="outlined" size="large" onClick={handlePublishClick}>
            Publish Goods
          </Button>
        </Stack>
      </Paper>

      <Paper sx={{ p: 4 }}>
        <Typography variant="h5" component="h2" sx={{ fontWeight: 'bold' }} gutterBottom>
        Notices
        </Typography>

        <Stack spacing={1}>
          {notices.slice(0, 5).map((notice) => (
            <Button
              key={notice.id}
              variant="text"
              sx={{ justifyContent: 'flex-start' }}
              onClick={() => navigate(`/notices/${notice.id}`)}
            >
              {notice.title}
            </Button>
          ))}

          {notices.length === 0 && (
            <Typography color="text.secondary">
             No notices yet.
            </Typography>
          )}
        </Stack>
      </Paper>

      <Paper sx={{ p: 4 }}>
         <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
          <Typography variant="h5" component="h2" sx={{ fontWeight: 'bold' }}>
            Latest Goods
          </Typography>

          <Button onClick={() => navigate('/goods')}>
            View All
          </Button>
        </Stack>

        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
            gap: 2,
          }}
        >
          {(latestGoods ?? []).map((item) => (
            <Paper
              key={item.id}
              sx={{ overflow: 'hidden', cursor: 'pointer' }}
              onClick={() => navigate(`/goods/${item.id}`)}
            >
              <Box
                component="img"
                src={item.mainImage || 'https://placehold.co/600x400?text=No+Image'}
                alt={item.title}
                sx={{
                  width: '100%',
                  height: 140,
                  objectFit: 'cover',
                  display: 'block',
                }}
              />

              <Box sx={{ p: 2 }}>
                <Typography sx={{ fontWeight: 'bold' }} noWrap>
                  {item.title}
                </Typography>

                <Typography color="primary" sx={{ fontWeight: 'bold' }}>
                  ${item.price}
                </Typography>

                <Typography variant="caption" color="text.secondary">
                  {formatDateTime(item.createdAt)}
                </Typography>
              </Box>
            </Paper>
          ))}

          {(latestGoods ?? []).length === 0 && (
            <Typography color="text.secondary">
              No goods yet.
            </Typography>
          )}
        </Box>
      </Paper>

      <Paper sx={{ p: 4 }}>
        <Typography variant="h5" component="h2" sx={{ fontWeight: 'bold' }} gutterBottom>
          Categories
        </Typography>

        {isLoading && <Typography>Loading categories...</Typography>}

        {error && <Typography color="error">Failed to load categories.</Typography>}

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 2 }}>
          {categories.map((item) => (
            <Chip
              key={item.id}
              label={item.name}
              clickable
              onClick={() => navigate(`/goods?categoryId=${item.id}`)}
            />
          ))}
        </Box>
      </Paper>


      <Paper sx={{ p: 4 }}>
        <Typography variant="h5" component="h2" sx={{ fontWeight: 'bold' }} gutterBottom>
          Next Features
        </Typography>

        <Typography color="text.secondary">
          Goods list, announcements, banners, and dashboard statistics will be added in later stages.
        </Typography>
      </Paper>

    </Stack>
  )
}