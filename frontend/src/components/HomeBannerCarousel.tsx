import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import { Box, IconButton, Paper, Stack, Typography } from '@mui/material'
import { useEffect, useState } from 'react'
import type { Banner } from '../api/bannerApi'

type HomeBannerCarouselProps = {
  banners: Banner[]
}

export default function HomeBannerCarousel({ banners }: HomeBannerCarouselProps) {
  const [currentIndex, setCurrentIndex] = useState(0)

  useEffect(() => {
    if (banners.length <= 1) {
      return
    }

    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % banners.length)
    }, 8000)

    return () => {
      window.clearInterval(timer)
    }
  }, [banners.length])

  if (banners.length === 0) {
    return null
  }

  const currentBanner = banners[currentIndex]

  const goToPrevious = () => {
    setCurrentIndex((prev) => {
      if (prev === 0) {
        return banners.length - 1
      }

      return prev - 1
    })
  }

  const goToNext = () => {
    setCurrentIndex((prev) => (prev + 1) % banners.length)
  }

  const openBannerLink = () => {
    if (currentBanner.linkUrl) {
      window.open(currentBanner.linkUrl, '_blank')
    }
  }

  return (
    <Paper sx={{ overflow: 'hidden', position: 'relative' }}>
      <Box
        component="img"
        src={currentBanner.imageUrl}
        alt={currentBanner.title || 'Homepage banner'}
        sx={{
          width: '100%',
          height: 280,
          objectFit: 'cover',
          display: 'block',
          cursor: currentBanner.linkUrl ? 'pointer' : 'default',
        }}
        onClick={openBannerLink}
      />

      {banners.length > 1 && (
        <>
          <IconButton
            aria-label="Previous banner"
            onClick={goToPrevious}
            sx={{
              position: 'absolute',
              left: 16,
              top: '50%',
              transform: 'translateY(-50%)',
              bgcolor: 'background.paper',
            }}
          >
            <ChevronLeftIcon />
          </IconButton>

          <IconButton
            aria-label="Next banner"
            onClick={goToNext}
            sx={{
              position: 'absolute',
              right: 16,
              top: '50%',
              transform: 'translateY(-50%)',
              bgcolor: 'background.paper',
            }}
          >
            <ChevronRightIcon />
          </IconButton>
        </>
      )}

      {(currentBanner.title || banners.length > 1) && (
        <Box sx={{ p: 2 }}>
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="h6" component="h2" sx={{ fontWeight: 'bold' }}>
              {currentBanner.title || 'CampusTrade'}
            </Typography>

            {banners.length > 1 && (
              <Stack direction="row" spacing={1}>
                {banners.map((banner, index) => (
                  <Box
                    key={banner.id}
                    onClick={() => setCurrentIndex(index)}
                    sx={{
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      cursor: 'pointer',
                      bgcolor: index === currentIndex ? 'text.primary' : 'divider',
                    }}
                  />
                ))}
              </Stack>
            )}
          </Stack>
        </Box>
      )}
    </Paper>
  )
}