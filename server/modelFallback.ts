export function isRetryableGeminiError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const status = (err as Error & { status?: unknown }).status;
  if (status === 429 || status === 503) return true;
  return /RESOURCE_EXHAUSTED|UNAVAILABLE|overloaded/i.test(err.message);
}
