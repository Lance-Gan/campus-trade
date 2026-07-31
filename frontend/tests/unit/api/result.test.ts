import {
  describe,
  expect,
  it,
} from 'vitest'
import {
  getErrorMessage,
  unwrapResult,
  type Result,
} from '@/api/result'

describe('result helpers', () => {
  it('should return data for a successful result', () => {
    const result: Result<{
      id: number
    }> = {
      code: 200,
      message: 'success',
      data: {
        id: 10,
      },
    }

    expect(
      unwrapResult(result),
    ).toEqual({
      id: 10,
    })
  })

  it('should throw the backend business message', () => {
    const result: Result<null> = {
      code: 400,
      message:
        'Category name already exists.',
      data: null,
    }

    expect(
      () => unwrapResult(result),
    ).toThrow(
      'Category name already exists.',
    )
  })

  it('should use a fallback for an empty backend message', () => {
    const result: Result<null> = {
      code: 500,
      message: '',
      data: null,
    }

    expect(
      () => unwrapResult(result),
    ).toThrow('Request failed.')
  })

  it('should read an Axios backend error message', () => {
    const error = {
      isAxiosError: true,

      message:
        'Request failed with status code 403',

      response: {
        data: {
          message:
            'Account is disabled.',
        },
      },
    }

    expect(
      getErrorMessage(error),
    ).toBe(
      'Account is disabled.',
    )
  })

  it('should read a normal Error message', () => {
    const error = new Error(
      'Network connection failed.',
    )

    expect(
      getErrorMessage(error),
    ).toBe(
      'Network connection failed.',
    )
  })

  it('should return a fallback for an unknown error', () => {
    expect(
      getErrorMessage({
        unexpected: true,
      }),
    ).toBe('Request failed.')
  })
})