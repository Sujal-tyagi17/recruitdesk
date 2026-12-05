// Tiny fetch wrapper: adds the demo user's token and turns error responses
// into thrown Errors with the server's message.

const TOKEN_KEY = 'recruitdesk-token';

function readToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || 'demo-riya';
  } catch {
    return 'demo-riya'; // storage can be blocked (private mode, sandboxed iframes)
  }
}

let token = readToken();

export function setToken(next) {
  token = next;
  try {
    localStorage.setItem(TOKEN_KEY, next);
  } catch {
    /* ignore: the choice just won't survive a reload */
  }
}

export const getToken = () => token;

export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = { Authorization: `Bearer ${token}` };
  let payload;
  if (form) payload = form; // FormData sets its own content type
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`/api${path}`, { method, headers, body: payload });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const STAGE_LABELS = {
  applied: 'Applied',
  screening: 'Screening',
  interview: 'Interview',
  offer: 'Offer',
  hired: 'Hired',
  rejected: 'Rejected',
};

export const formatNotice = (days) =>
  days === null || days === undefined ? 'Unknown' : days === 0 ? 'Immediate' : `${days} days`;
