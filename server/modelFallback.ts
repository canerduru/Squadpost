// Per-call cap so a hung Gemini request fails instead of leaving the UI spinning; image and voice-note calls need the headroom.
export const GEMINI_TIMEOUT_MS = 180_000;

export function isGeminiTimeout(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
}

// 402 RESOURCE_EXHAUSTED: the project's prepaid credits are used up. Billing is per project, so the fallback
// model would fail the same way, and waiting does not help.
export function isGeminiCreditsDepleted(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (err as Error & { status?: unknown }).status === 402 || /"code":\s*402|prepayment credits are depleted/i.test(err.message);
}

export function isRetryableGeminiError(err: unknown): boolean {
  if (!(err instanceof Error) || isGeminiCreditsDepleted(err)) return false;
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

function logTokens(log: (message: string) => void, model: string, response: unknown): void {
  const usage = (response as { usageMetadata?: Record<string, number | undefined> } | null)?.usageMetadata;
  const n = (key: string) => usage?.[key] ?? 0;
  log(
    `[gemini] ${model} tokens in=${n('promptTokenCount')} out=${n('candidatesTokenCount')} thinking=${n('thoughtsTokenCount')} total=${n('totalTokenCount')}`,
  );
}

export function installModelFallback<T extends GenerateContentHost>(
  ai: T,
  fallbacks: Record<string, string>,
  log: (message: string) => void = console.log,
): T {
  const original = ai.models.generateContent.bind(ai.models);
  ai.models.generateContent = async (params: { model: string }) => {
    let model = params.model;
    let response: unknown;
    try {
      response = await original(params);
    } catch (err) {
      const fallback = fallbacks[params.model];
      if (!fallback || fallback === params.model || !isRetryableGeminiError(err)) throw err;
      log(`[gemini] ${params.model} failed (${describeError(err)}) → retrying with ${fallback}`);
      model = fallback;
      response = await original({ ...params, model });
    }
    logTokens(log, model, response);
    return response;
  };
  return ai;
}
