import { useState } from 'react'
import type { ReactNode } from 'react'
import ConfirmActionDialog from '../components/ConfirmActionDialog'

type ConfirmColor = 'primary' | 'error' | 'warning' | 'success' | 'info'

type ConfirmOptions = {
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  color?: ConfirmColor
  onConfirm: () => void
}

type ConfirmState = ConfirmOptions & {
  open: boolean
}

export function useConfirmDialog() {
  const [state, setState] = useState<ConfirmState | null>(null)

  const confirm = (options: ConfirmOptions) => {
    setState({
      ...options,
      open: true,
    })
  }

  const close = () => {
    setState(null)
  }

  const dialog: ReactNode = (
    <ConfirmActionDialog
      open={Boolean(state?.open)}
      title={state?.title || ''}
      message={state?.message || ''}
      confirmText={state?.confirmText || 'Confirm'}
      cancelText={state?.cancelText || 'Cancel'}
      color={state?.color || 'primary'}
      onClose={close}
      onConfirm={() => {
        state?.onConfirm()
        close()
      }}
    />
  )

  return {
    confirm,
    confirmDialog: dialog,
  }
}