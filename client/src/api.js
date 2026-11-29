export class ApiError extends Error {
  constructor(status, data) { super(data?.error || 'error'); this.status = status; this.data = data; }
}
async function req(method, url, body) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  // a request that hangs on a bad connection counts as offline after 20s
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), method === 'GET' ? 20000 : 60000);
  opts.signal = ctl.signal;
  let res;
  try { res = await fetch('/api' + url, opts); } catch (e) { throw new TypeError(e?.name === 'AbortError' ? 'network timeout' : e?.message || 'network'); } finally { clearTimeout(timer); }
  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('json')) data = await res.json(); else data = await res.text();
  if (res.status === 401 && !url.startsWith('/auth/login')) window.dispatchEvent(new Event('ww-unauthorized'));
  if (res.status === 423) window.dispatchEvent(new Event('ww-locked'));
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}
export const api = {
  get: (u) => req('GET', u),
  post: (u, b = {}) => req('POST', u, b),
  put: (u, b = {}) => req('PUT', u, b),
  del: (u) => req('DELETE', u),
};
export function qs(obj) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    p.set(k, Array.isArray(v) ? v.join(',') : v);
  }
  const s = p.toString();
  return s ? '?' + s : '';
}
