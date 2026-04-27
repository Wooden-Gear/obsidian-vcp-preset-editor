// src/api/vcptavern.ts
// Network helper for VCPTavern admin API

export type Auth =
  | { type: 'basic'; username?: string; password?: string; token?: string }
  | { type: 'bearer'; token: string };

function stripTrailingSlash(url: string) {
  return url.replace(/\/+$/, '');
}

function encodeBasic(username: string, password: string, token?: string) {
  if (token) return token;
  const user = String(username || '');
  const pass = String(password || '');
  if (!user && !pass) return '';
  const raw = `${user}:${pass}`;
  // browser btoa vs Node Buffer - use globalThis to avoid TypeScript "Buffer" symbol errors
  if (typeof (globalThis as any).btoa === 'function') {
    return (globalThis as any).btoa(raw);
  }
  const globalBuf = (globalThis as any).Buffer;
  if (typeof globalBuf !== 'undefined' && typeof globalBuf.from === 'function') {
    return globalBuf.from(raw).toString('base64');
  }
  throw new Error('No base64 encoder available in this environment');
}

function buildHeaders(auth?: Auth, contentType?: string) {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (contentType) headers['Content-Type'] = contentType;
  if (auth) {
    if ((auth as any).type === 'basic') {
      const a = auth as { type: 'basic'; username?: string; password?: string; token?: string };
      const token = encodeBasic(a.username || '', a.password || '', a.token);
      if (token) headers['Authorization'] = `Basic ${token}`;
    } else {
      const a = auth as { type: 'bearer'; token: string };
      if (a.token) headers['Authorization'] = `Bearer ${a.token}`;
    }
  }
  return headers;
}

async function safeJson(res: Response) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (e) {
    return text;
  }
}

/**
 * List preset names
 */
export async function listPresets(baseUrl: string, auth?: Auth): Promise<string[]> {
  const url = `${stripTrailingSlash(baseUrl)}/admin_api/vcptavern/presets`;
  const res = await fetch(url, { method: 'GET', headers: buildHeaders(auth) });
  if (!res.ok) {
    const body = await safeJson(res);
    throw new Error(`Failed to list presets: ${res.status} ${typeof body === 'string' ? body : JSON.stringify(body)}`);
  }
  return await res.json();
}

/**
 * Get one preset by name
 */
export async function getPreset(baseUrl: string, name: string, auth?: Auth): Promise<any> {
  const url = `${stripTrailingSlash(baseUrl)}/admin_api/vcptavern/presets/${encodeURIComponent(name)}`;
  const res = await fetch(url, { method: 'GET', headers: buildHeaders(auth) });
  if (!res.ok) {
    const body = await safeJson(res);
    throw new Error(`Failed to get preset ${name}: ${res.status} ${typeof body === 'string' ? body : JSON.stringify(body)}`);
  }
  return await res.json();
}

/**
 * Save/update a preset (POST)
 */
export async function savePreset(
  baseUrl: string,
  name: string,
  preset: any,
  auth?: Auth
): Promise<{ message: string; name: string } | any> {
  const url = `${stripTrailingSlash(baseUrl)}/admin_api/vcptavern/presets/${encodeURIComponent(name)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: buildHeaders(auth, 'application/json'),
    body: JSON.stringify(preset),
  });
  const parsed = await safeJson(res);
  if (!res.ok) {
    throw new Error(
      `Failed to save preset ${name}: ${res.status} ${typeof parsed === 'string' ? parsed : JSON.stringify(parsed)}`
    );
  }
  return parsed;
}

/**
 * Delete a preset
 */
export async function deletePreset(baseUrl: string, name: string, auth?: Auth): Promise<{ message: string } | any> {
  const url = `${stripTrailingSlash(baseUrl)}/admin_api/vcptavern/presets/${encodeURIComponent(name)}`;
  const res = await fetch(url, { method: 'DELETE', headers: buildHeaders(auth) });
  const parsed = await safeJson(res);
  if (!res.ok) {
    throw new Error(
      `Failed to delete preset ${name}: ${res.status} ${typeof parsed === 'string' ? parsed : JSON.stringify(parsed)}`
    );
  }
  return parsed;
}

// End of file
