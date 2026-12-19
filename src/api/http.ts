/**
 * Form POSTs to STRING and the Jensen Lab API. Both send
 * `Access-Control-Allow-Origin: *`, and a urlencoded POST is a "simple"
 * request, so the browser calls them directly with no preflight or proxy.
 */
import { version } from 'virtual:cyweb-app-meta'

/** Sent with every request, as desktop sends `string_app_v<version>`. */
export const CALLER_IDENTITY = `string_app_web_v${version}`

export class StringApiError extends Error {}

export async function postForm<T>(
  url: string,
  params: Record<string, string | number | undefined>,
  signal?: AbortSignal,
): Promise<T> {
  const body = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined) body.set(k, String(v))
  body.set('caller_identity', CALLER_IDENTITY)

  let res: Response
  try {
    res = await fetch(url, { method: 'POST', body, signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new StringApiError(`Cannot connect to ${new URL(url).host}`)
  }
  const text = await res.text()
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new StringApiError(`${new URL(url).host} returned ${res.status}: ${text.slice(0, 200)}`)
  }
  // STRING reports errors as {"Error": ..., "ErrorMessage": ...} (sometimes in an array).
  const err = (Array.isArray(json) ? json[0] : json) as { Error?: string; ErrorMessage?: string } | undefined
  if (err && typeof err === 'object' && (err.ErrorMessage || err.Error))
    throw new StringApiError(String(err.ErrorMessage || err.Error))
  if (!res.ok) throw new StringApiError(`${new URL(url).host} returned ${res.status}`)
  return json as T
}
