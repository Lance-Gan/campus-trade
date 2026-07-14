import { request } from './request'
import { unwrapResult, type Result } from './result'

export type FileUploadResponse = {
  url: string
  objectName: string
  contentType: string
  size: number
}

export async function uploadImage(file: File, folder = 'common') {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('folder', folder)

  const result = await request.post<unknown, Result<FileUploadResponse>>(
    '/api/file/upload',
    formData
  )

  return unwrapResult(result)
}