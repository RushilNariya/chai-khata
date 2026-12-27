const DEFAULT_API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
const TOKEN_KEY = 'chai_khata_token';
const API_URL_KEY = 'chai_khata_api_url';

export function getApiBaseUrl() {
  try {
    const custom = localStorage.getItem(API_URL_KEY);
    if (custom && custom.trim()) {
      const cleaned = custom.trim().replace(/\/$/, '');
      if (!/^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?(\/|$)/i.test(cleaned)) {
        return cleaned;
      }
      localStorage.removeItem(API_URL_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_API_BASE_URL;
}

export function setCustomApiBaseUrl(url) {
  try {
    if (url && url.trim()) {
      localStorage.setItem(API_URL_KEY, url.trim().replace(/\/$/, ''));
    } else {
      localStorage.removeItem(API_URL_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export async function apiRequest(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const method = (options.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 3 : 1;
  const baseUrl = getApiBaseUrl();

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers,
      });
    } catch (err) {
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      throw new Error(
        `Cannot reach server (${baseUrl}). Check internet or Server Endpoint. [${err?.message || 'Network error'}]`
      );
    }

    if (
      attempt < maxAttempts &&
      [502, 503, 504].includes(response.status)
    ) {
      await new Promise((r) => setTimeout(r, 1200));
      continue;
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const error = new Error(data.error || `Request failed (${response.status})`);
      error.status = response.status;
      error.data = data;
      throw error;
    }

    return data;
  }
}

export async function apiDownload(path, filename) {
  const token = getStoredToken();
  const baseUrl = getApiBaseUrl();
  const isCapacitorNative =
    typeof window !== 'undefined' &&
    Boolean(window.Capacitor?.isNativePlatform?.());

  // On Android APK (Capacitor WebView), blob:<a download> is blocked by Android WebView.
  // Hand off a short-lived 60s signed HTTPS download URL to the system browser / Download Manager.
  if (isCapacitorNative && path.startsWith('/analytics/export/')) {
    const tokenRes = await apiRequest('/analytics/export-token', { method: 'POST' });
    const sep = path.includes('?') ? '&' : '?';
    const directUrl = `${baseUrl}${path}${sep}dl_token=${encodeURIComponent(
      tokenRes.downloadToken
    )}`;
    const opened = window.open(directUrl, '_system');
    if (!opened) {
      window.location.href = directUrl;
    }
    return;
  }

  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${baseUrl}${path}`, { headers });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Download failed (${response.status})`);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

export async function apiUpload(path, formData) {
  const token = getStoredToken();
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    method: 'POST',
    headers,
    body: formData,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Upload failed (${response.status})`);
  }
  return data;
}
