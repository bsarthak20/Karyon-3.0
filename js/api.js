/* Centralized API client. Authentication cookies are HttpOnly; only the
   short-lived CSRF nonce is readable by this page. */
const Api = (() => {
  const apiBase = (window.KARYON_CONFIG?.apiBaseUrl ||
    `${window.location.origin}/api/v1`).replace(/\/$/, '');
  let csrfToken = '';
  let refreshPromise = null;

  function readCsrfCookie() {
    const cookie = document.cookie.split('; ').find(item => item.startsWith('karyon_csrf='));
    return cookie ? decodeURIComponent(cookie.slice('karyon_csrf='.length)) : '';
  }

  async function ensureCsrf() {
    csrfToken = readCsrfCookie() || csrfToken;
    if (csrfToken) return csrfToken;
    const response = await fetch(`${apiBase}/auth/csrf`, { credentials: 'include' });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body?.success) throw new Error(body?.error?.message || 'Unable to verify this request.');
    csrfToken = body.data.token || readCsrfCookie();
    return csrfToken;
  }

  async function rawRequest(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = new Headers(options.headers || {});
    let body = options.body;
    if (body && !(body instanceof FormData) && typeof body !== 'string') {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(body);
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const token = await ensureCsrf();
      headers.set('X-CSRF-Token', token);
    }
    const response = await fetch(`${apiBase}${path}`, {
      ...options,
      method,
      headers,
      body,
      credentials: 'include'
    });
    const payload = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(payload?.error?.message || `Request failed (${response.status}).`);
      error.status = response.status;
      error.code = payload?.error?.code;
      error.details = payload?.error?.details || [];
      throw error;
    }
    return payload?.data;
  }

  async function refresh() {
    if (!refreshPromise) {
      refreshPromise = rawRequest('/auth/refresh', { method: 'POST' })
        .finally(() => { refreshPromise = null; });
    }
    return refreshPromise;
  }

  // async function request(path, options = {}) {
  //   try {
  //     return await rawRequest(path, options);
  //   } catch (error) {
  //     const method = (options.method || 'GET').toUpperCase();
  //     const noRetry = options.noRetry || path === '/auth/login' || path === '/auth/register' ||
  //       path === '/auth/refresh' || path === '/auth/csrf' || path === '/auth/logout';
  //     if (error.status !== 401 || noRetry) throw error;
  //     try {
  //       await refresh();
  //       return await rawRequest(path, { ...options, noRetry: true });
  //     } catch (refreshError) {
  //       if (refreshError.status === 401) {
  //         csrfToken = '';
  //         window.dispatchEvent(new CustomEvent('karyon:session-expired'));
  //       }
  //       throw refreshError;
  //     }
  //   }
  // }

  return {
    baseUrl: apiBase,
    get: path => request(path),
    post: (path, body = {}) => request(path, { method: 'POST', body }),
    patch: (path, body = {}) => request(path, { method: 'PATCH', body }),
    delete: path => request(path, { method: 'DELETE' }),
    upload(path, file) {
      const body = new FormData();
      body.append('file', file);
      return request(path, { method: 'POST', body });
    }
  };
})();
