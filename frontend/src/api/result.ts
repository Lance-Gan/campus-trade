import axios from 'axios'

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
  if (axios.isAxiosError(error)) {
    const responseData = error.response?.data as { message?: string } | undefined

    if (responseData?.message) {
      return responseData.message
    }

    return error.message || 'Request failed.'
  }

  if (error instanceof Error) {
    return error.message
  }

  return 'Request failed.'
}