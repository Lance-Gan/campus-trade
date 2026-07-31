import {
  render,
  screen,
} from '@testing-library/react'
import {
  describe,
  expect,
  it,
} from 'vitest'
import DashboardPieChartCard from '@/components/DashboardPieChartCard'
import RecentActivitiesCard from '@/components/RecentActivitiesCard'

describe('DashboardPieChartCard', () => {
  it('should show an empty-data message', () => {
    render(
      <DashboardPieChartCard
        title="Goods Status"
        data={[]}
      />,
    )

    expect(
      screen.getByText(
        'Goods Status',
      ),
    ).toBeInTheDocument()

    expect(
      screen.getByText(
        'No data available.',
      ),
    ).toBeInTheDocument()
  })
})

describe('RecentActivitiesCard', () => {
  it('should show an empty message', () => {
    render(
      <RecentActivitiesCard
        activities={[]}
      />,
    )

    expect(
      screen.getByText(
        'No recent activities.',
      ),
    ).toBeInTheDocument()
  })

  it('should render recent activities', () => {
    render(
      <RecentActivitiesCard
        activities={[
          {
            type:
              'GOODS',

            title:
              'Mechanical Keyboard',

            description:
              'Goods created with status PENDING',

            createdAt:
              '2026-07-07T20:55:05',
          },

          {
            type:
              'ORDER',

            title:
              'CT202607070001',

            description:
              'Order created with status WAIT_SELLER_CONFIRM',

            createdAt:
              '2026-07-07T21:00:00',
          },
        ]}
      />,
    )

    expect(
      screen.getByText(
        'Mechanical Keyboard',
      ),
    ).toBeInTheDocument()

    expect(
      screen.getByText(
        'CT202607070001',
      ),
    ).toBeInTheDocument()

    expect(
      screen.getByText(
        '2026-07-07 20:55',
      ),
    ).toBeInTheDocument()
  })
})