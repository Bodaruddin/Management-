export interface StudentApiResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  message?: string;
  isAccessDisabled?: boolean;
  isFeePending?: boolean;
}

export const ACCESS_UNAVAILABLE_TEXT =
  'Access is currently unavailable. Please contact your school administration.';

export async function studentApiFetch<T = any>(
  authenticatedFetch: (path: string, init?: RequestInit) => Promise<Response>,
  path: string,
  init?: RequestInit,
): Promise<StudentApiResult<T>> {
  try {
    const res = await authenticatedFetch(path, init);
    const body: any = await res.json().catch(() => null);
    if (res.ok) {
      return { ok: true, status: res.status, data: body as T };
    }
    const code = typeof body?.error === 'string' ? body.error : undefined;
    const message =
      typeof body?.message === 'string'
        ? body.message
        : typeof body?.error === 'string'
          ? body.error
          : `Request failed (${res.status})`;
    return {
      ok: false,
      status: res.status,
      data: body as T | null,
      error: code,
      message,
      isAccessDisabled: res.status === 403 && code === 'ACCESS_DISABLED',
      isFeePending: res.status === 403 && code === 'FEE_PENDING',
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: 'NETWORK_ERROR',
      message: err?.message || 'Could not connect to the school server. Please check your internet connection.',
    };
  }
}

export function formatRupees(amount: number | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₹0';
  return `₹${Math.round(num).toLocaleString('en-IN')}`;
}
