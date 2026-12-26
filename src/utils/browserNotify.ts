export const BROWSER_NOTIFY_KEY = 'squadpost.v1.browserNotify';
const SHOWN_KEY = 'squadpost.v1.notifyShown';
const MAX_SHOWN = 200;

export const trimShownKeys = (shown: Set<string>): string[] => [...shown].slice(-MAX_SHOWN);

export function readShownKeys(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SHOWN_KEY) ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : []);
  } catch {
    return new Set();
  }
}

export function writeShownKeys(shown: Set<string>): void {
  try {
    window.localStorage.setItem(SHOWN_KEY, JSON.stringify(trimShownKeys(shown)));
  } catch {
    // Private mode or full storage: a notification may show once more after a reload.
  }
}
