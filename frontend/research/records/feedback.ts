import { ApiError, describe } from '@/api/invoke'

export function writeErrorText(error: unknown): string {
  if (error instanceof ApiError && error.code === 'uncertain') {
    return '保存结果未确认：当前内容已保留。再点一次会先核对上次回执，不会重复写入。'
  }
  return describe(error)
}
