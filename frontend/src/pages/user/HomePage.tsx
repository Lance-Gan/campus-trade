import { useQuery } from '@tanstack/react-query'
import { Box, Button, Chip, Paper, Stack, Typography } from '@mui/material'
import { useNavigate } from 'react-router-dom'
import { getCategories } from '../../api/categoryApi'
import { isLoggedIn } from '../../utils/auth'
import { getNotices } from '../../api/noticeApi'
import { getBanners } from '../../api/bannerApi'
import HomeBannerCarousel from '../../components/HomeBannerCarousel'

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
    </Stack>
  )
}