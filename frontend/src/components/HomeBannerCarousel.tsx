import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import { Box, IconButton, Paper, Stack, Typography } from '@mui/material'
import { useEffect, useMemo, useState } from 'react'
import type { Banner } from '../api/bannerApi'

const BANNER_AUTO_PLAY_INTERVAL_MS = 15000

type HomeBannerCarouselProps = {
  banners: Banner[]
}

export default function HomeBannerCarousel({ banners }: HomeBannerCarouselProps) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [timerVersion, setTimerVersion] = useState(0)

  const displayIndex = useMemo(() => {
    if (banners.length === 0) {
      return 0
    }

    return Math.min(currentIndex, banners.length - 1)
  }, [banners.length, currentIndex])

  const currentBanner = banners[displayIndex]

  useEffect(() => {
    if (banners.length <= 1) {
      return
    }

    const timer = window.setTimeout(() => {
      setCurrentIndex((prev) => (prev + 1) % banners.length)
    }, BANNER_AUTO_PLAY_INTERVAL_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [banners.length, currentIndex, timerVersion])

  const resetAutoPlayTimer = () => {
    setTimerVersion((prev) => prev + 1)
  }

  const goToPrevious = () => {
    setCurrentIndex((prev) => {
      if (banners.length === 0) {
        return 0
      }

      if (prev === 0) {
        return banners.length - 1
      }

      return prev - 1
    })

    resetAutoPlayTimer()
  }

  const goToNext = () => {
    setCurrentIndex((prev) => {
      if (banners.length === 0) {
        return 0
      }

      return (prev + 1) % banners.length
    })

    resetAutoPlayTimer()
  }

  const selectBanner = (index: number) => {
    setCurrentIndex(index)
    resetAutoPlayTimer()
  }

  const openBannerLink = () => {
    if (currentBanner?.linkUrl) {
      window.open(currentBanner.linkUrl, '_blank')
    }
  }

  if (!currentBanner) {
    return null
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
          <Stack
            direction="row"
            sx={{ alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Typography variant="h6" component="h2" sx={{ fontWeight: 'bold' }}>
              {currentBanner.title || 'CampusTrade'}
            </Typography>

            {banners.length > 1 && (
              <Stack direction="row" spacing={1}>
                {banners.map((banner, index) => (
                  <Box
                    key={banner.id}
                    onClick={() => selectBanner(index)}
                    sx={{
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      cursor: 'pointer',
                      bgcolor: index === displayIndex ? 'text.primary' : 'divider',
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