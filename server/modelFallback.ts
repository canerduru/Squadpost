// Per-call cap so a hung Gemini request fails instead of leaving the UI spinning; image and voice-note calls need the headroom.
export const GEMINI_TIMEOUT_MS = 180_000;

export function isGeminiTimeout(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
}

export function isRetryableGeminiError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const status = (err as Error & { status?: unknown }).status;
  if (status === 429 || status === 503) return true;
  return /RESOURCE_EXHAUSTED|UNAVAILABLE|overloaded/i.test(err.message);
}

// Method shorthand keeps the parameter bivariant so GoogleGenAI's wider params type still matches.
type GenerateContentHost = {
  models: { generateContent(params: { model: string }): Promise<unknown> };
};

function describeError(err: unknown): string {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return String(status);
  return err instanceof Error ? err.message.slice(0, 80) : 'unknown error';
}

export function installModelFallback<T extends GenerateContentHost>(
  ai: T,
  fallbacks: Record<string, string>,
  log: (message: string) => void = console.warn,
): T {
  const original = ai.models.generateContent.bind(ai.models);
  ai.models.generateContent = async (params: { model: string }) => {
    try {
      return await original(params);
    } catch (err) {
      const fallback = fallbacks[params.model];
      if (!fallback || fallback === params.model || !isRetryableGeminiError(err)) throw err;
      log(`[gemini] ${params.model} failed (${describeError(err)}) → retrying with ${fallback}`);
      return original({ ...params, model: fallback });
    }
  };
  return ai;
}
