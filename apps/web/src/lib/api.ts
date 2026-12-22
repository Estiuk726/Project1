'use client';

/** Result of a call to our own /api/v1. Never throws for HTTP errors. */
export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; code: string; message: string };

/**
 * Calls the FlightMates API from the browser. Session cookies travel automatically; on 401 the
 * page sends the user to log in.
 */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: init.body === undefined ? {} : { 'content-type': 'application/json' },
      body: init.body === undefined ? null : JSON.stringify(init.body),
      credentials: 'same-origin',
    });
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK',
      message: 'You seem to be offline. Try again.',
    };
  }
  const text = await response.text();
  const body: unknown = text ? JSON.parse(text) : null;
  if (response.ok) return { ok: true, status: response.status, data: body as T };
  const error = (body as { error?: { code?: string; message?: string } } | null)?.error;
  return {
    ok: false,
    status: response.status,
    code: error?.code ?? 'ERROR',
    message: error?.message ?? 'Something went wrong. Please try again.',
  };
}

/** A text field from a submitted form ('' when missing). */
export function formText(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}
