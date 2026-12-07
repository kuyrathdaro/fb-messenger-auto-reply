/**
 * Strict Single-Chat Thread Lock utilities.
 * Ensures the Playwright agent only ever reads from and replies to one exact Messenger thread.
 */

const THREAD_PATTERNS: RegExp[] = [
  /^\/(?:e2ee\/)?t\/([^/?#]+)/i,
  /^\/messages\/(?:e2ee\/)?t\/([^/?#]+)/i,
];

const ALLOWED_HOSTS = new Set([
  'www.messenger.com',
  'messenger.com',
  'www.facebook.com',
  'facebook.com',
  'm.facebook.com',
]);

export function extractThreadId(rawUrl: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    return null;
  }

  for (const pattern of THREAD_PATTERNS) {
    const match = parsed.pathname.match(pattern);
    if (match?.[1]) {
      return match[1].trim();
    }
  }

  return null;
}

export function isLockedThreadUrl(currentUrl: string, lockedThreadId: string | null): boolean {
  if (!lockedThreadId) return false;
  const currentThreadId = extractThreadId(currentUrl);
  return currentThreadId !== null && currentThreadId === lockedThreadId;
}

export function isAuthOrCheckpointUrl(currentUrl: string): boolean {
  try {
    const parsed = new URL(currentUrl);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (!ALLOWED_HOSTS.has(host)) return false;

    return (
      path.includes('/login') ||
      path.includes('/checkpoint') ||
      path.includes('/two_step_verification') ||
      path.includes('/recover') ||
      path === '/' ||
      path === ''
    );
  } catch {
    return false;
  }
}
