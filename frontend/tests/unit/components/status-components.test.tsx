import {
  render,
  screen,
} from '@testing-library/react'
import {
  describe,
  expect,
  it,
} from 'vitest'
import GoodsStatusChip from '@/components/GoodsStatusChip'
import MessageReadIndicator from '@/components/MessageReadIndicator'

describe('GoodsStatusChip', () => {
  it('should render the status label', () => {
    render(
      <GoodsStatusChip
        status="ON_SALE"
      />,
    )

    expect(
      screen.getByText(
        'ON_SALE',
      ),
    ).toBeInTheDocument()
  })

  it('should render nothing when status is missing', () => {
    const {
      container,
    } = render(
      <GoodsStatusChip
        status={null}
      />,
    )

    expect(
      container,
    ).toBeEmptyDOMElement()
  })
})

describe('MessageReadIndicator', () => {
  it('should show an unread indicator', () => {
    render(
      <MessageReadIndicator
        status="UNREAD"
      />,
    )

    expect(
      screen.getByLabelText(
        'Unread',
      ),
    ).toBeInTheDocument()

    expect(
      screen.queryByLabelText(
        'Read',
      ),
    ).not.toBeInTheDocument()
  })

  it('should show a read indicator', () => {
    render(
      <MessageReadIndicator
        status="READ"
      />,
    )

    expect(
      screen.getByLabelText(
        'Read',
      ),
    ).toBeInTheDocument()
  })
})