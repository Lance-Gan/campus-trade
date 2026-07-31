import {
  render,
  screen,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import ConfirmActionDialog from '@/components/ConfirmActionDialog'

describe('ConfirmActionDialog', () => {
  it('should not show content when closed', () => {
    render(
      <ConfirmActionDialog
        open={false}
        title="Delete goods"
        message="Delete this goods item?"
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    )

    expect(
      screen.queryByText(
        'Delete goods',
      ),
    ).not.toBeInTheDocument()
  })

  it('should display the configured content', () => {
    render(
      <ConfirmActionDialog
        open
        title="Disable user"
        message="This user will be unable to sign in."
        confirmText="Disable"
        cancelText="Keep Active"
        color="warning"
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    )

    expect(
      screen.getByText(
        'Disable user',
      ),
    ).toBeInTheDocument()

    expect(
      screen.getByText(
        'This user will be unable to sign in.',
      ),
    ).toBeInTheDocument()

    expect(
      screen.getByRole(
        'button',
        {
          name: 'Disable',
        },
      ),
    ).toBeInTheDocument()

    expect(
      screen.getByRole(
        'button',
        {
          name: 'Keep Active',
        },
      ),
    ).toBeInTheDocument()
  })

  it('should call onConfirm', async () => {
    const user =
      userEvent.setup()

    const onConfirm =
      vi.fn()

    render(
      <ConfirmActionDialog
        open
        title="Delete conversation"
        message="Delete this conversation?"
        confirmText="Delete"
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />,
    )

    await user.click(
      screen.getByRole(
        'button',
        {
          name: 'Delete',
        },
      ),
    )

    expect(
      onConfirm,
    ).toHaveBeenCalledTimes(1)
  })

  it('should call onClose', async () => {
    const user =
      userEvent.setup()

    const onClose =
      vi.fn()

    render(
      <ConfirmActionDialog
        open
        title="Delete conversation"
        message="Delete this conversation?"
        onClose={onClose}
        onConfirm={vi.fn()}
      />,
    )

    await user.click(
      screen.getByRole(
        'button',
        {
          name: 'Cancel',
        },
      ),
    )

    expect(
      onClose,
    ).toHaveBeenCalledTimes(1)
  })

  it('should disable buttons while loading', () => {
    render(
      <ConfirmActionDialog
        open
        loading
        title="Delete goods"
        message="Delete this goods item?"
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    )

    expect(
      screen.getByRole(
        'button',
        {
          name: 'Cancel',
        },
      ),
    ).toBeDisabled()

    expect(
      screen.getByRole(
        'button',
        {
          name: 'Processing...',
        },
      ),
    ).toBeDisabled()
  })
})