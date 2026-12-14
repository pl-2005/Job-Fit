export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message) }
}

let session: Promise<string> | undefined

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api/v1' + path, init)
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new ApiError(response.status, body?.message || '无法连接工作台，请检查本机服务',body?.code)
  }
  if (response.headers.get('Content-Type')?.startsWith('application/zip')) return await response.blob() as T
  return response.status === 204 ? undefined as T : response.json()
}

function token() {
  return session ??= request<{ csrfToken: string }>('/session')
    .then(s => s.csrfToken).catch(error => { session = undefined; throw error })
}

/** 复用同源会话的 CSRF 令牌，遇到 401 或 403 时刷新会话并重试一次。 */
async function authenticated<T>(run: (csrf: string) => Promise<T>) {
  const csrf = await token()
  try { return await run(csrf) }
  catch (error) {
    if (!(error instanceof ApiError && [401, 403].includes(error.status))) throw error
    if (await token() === csrf) session = undefined
    return run(await token())
  }
}

export function read<T>(path: string) {
  return authenticated(() => request<T>(path))
}

/** 沿服务端返回的游标逐页读取，直至取完整个列表。 */
export async function readPages<T>(path: string) {
  const result: T[] = []
  let cursor: string | null = null
  do {
    const page: { items: T[]; nextCursor: string | null } =
      await read(path + (path.includes('?')?'&':'?') + 'limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''))
    result.push(...page.items)
    cursor = page.nextCursor
  } while (cursor)
  return result
}

export type Asset = { id: string; name: string; byteSize: number; mimeType: string }
export const contentUrl = (id: string) => '/api/v1/files/' + id + '/content'

export function upload(file: File, purpose: 'import' | 'photo' | 'application_external' | 'interview', key: string) {
  const body = new FormData()
  body.append('file', file)
  body.append('purpose', purpose)
  return authenticated(csrf => request<Asset>('/files', { method: 'POST', body, headers: {
    'X-CSRF-Token': csrf, 'Idempotency-Key': key,
  } }))
}

// One instance per open form. Preserve the key when retrying after a lost response.
export function writer() {
  let previous = ''
  let key = ''
  return async <T = void>(path: string, method: string, data?: unknown) => {
    const body = JSON.stringify(data)
    const input = method + path + body
    if (input !== previous) {
      previous = input
      key = crypto.randomUUID()
    }
    return authenticated(csrf => request<T>(path, { method, body, headers: {
      'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'Idempotency-Key': key,
    } }))
  }
}
