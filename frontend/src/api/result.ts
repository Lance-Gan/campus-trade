export type Result<T> = {
  code: number
  message: string
  data: T
}

export function unwrapResult<T>(result: Result<T>) {
  if (result.code !== 200) {
    throw new Error(result.message || 'Request failed.')
  }

  return result.data
}

export function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }

  return 'Request failed.'
}