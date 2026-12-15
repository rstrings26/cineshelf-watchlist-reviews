// Talks to the CineShelf API and remembers who is signed in.
const KEY = 'cineshelf_token';

export const session = { token: localStorage.getItem(KEY), user: null };
const listeners = new Set();
export const onSession = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn(session.user));

export async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session.token) headers.Authorization = `Bearer ${session.token}`;

  let res;
  try {
    res = await fetch('/api' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error('Cannot reach the server. Is CineShelf running?'), { status: 0 });
  }
  let json = null;
  try { json = await res.json(); } catch { /* empty body */ }
  if (res.status === 401 && session.token && !path.startsWith('/auth/login')) signOut();
  if (!res.ok) throw Object.assign(new Error((json && json.error) || 'Something went wrong.'), { status: res.status });
  return json;
}

export async function loadSession() {
  if (session.token) {
    try { session.user = (await api('/auth/me')).user; } catch { /* signOut already ran on 401 */ }
  }
  emit();
}

export function signIn({ token, user }) {
  session.token = token;
  session.user = user;
  localStorage.setItem(KEY, token);
  emit();
}

export function signOut() {
  session.token = null;
  session.user = null;
  localStorage.removeItem(KEY);
  emit();
}
