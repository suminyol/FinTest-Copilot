import { AppError } from '../../../lib/errors.js';

/** HTTP client for the Python AI service. Only this server holds the internal token. */
export interface AiClientConfig {
  baseUrl: string;
  token: string;
  timeoutMs: number;
}

export interface AiClient {
  readonly enabled: boolean;
  health(): Promise<{
    reachable: boolean;
    llmConfigured: boolean;
    provider: string | null;
    model: string | null;
  }>;
  post<T>(path: string, body: unknown): Promise<T>;
}

export class AiServiceError extends AppError {}

export function createAiClient(config: AiClientConfig): AiClient {
  const enabled = !!config.baseUrl && !!config.token;
  const url = (p: string) => new URL(p, config.baseUrl).toString();

  return {
    enabled,
    async health() {
      if (!config.baseUrl)
        return { reachable: false, llmConfigured: false, provider: null, model: null };
      try {
        const res = await fetch(url('/health'), { signal: AbortSignal.timeout(3000) });
        const body = (await res.json()) as {
          llmConfigured?: boolean;
          provider?: string;
          model?: string | null;
        };
        return {
          reachable: res.ok,
          llmConfigured: !!body.llmConfigured,
          provider: body.provider ?? null,
          model: body.model ?? null,
        };
      } catch {
        return { reachable: false, llmConfigured: false, provider: null, model: null };
      }
    },
    async post<T>(path: string, body: unknown): Promise<T> {
      if (!enabled) {
        throw new AiServiceError(
          503,
          'AI_NOT_CONFIGURED',
          'AI features are disabled (AI_SERVICE_URL / AI_SERVICE_TOKEN)',
        );
      }
      let res: Response;
      try {
        res = await fetch(url(path), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Internal-Token': config.token },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(config.timeoutMs),
        });
      } catch (err) {
        const timeout = (err as Error).name === 'TimeoutError';
        throw new AiServiceError(
          timeout ? 504 : 502,
          timeout ? 'AI_TIMEOUT' : 'AI_SERVICE_UNAVAILABLE',
          timeout ? 'The AI service did not respond in time' : 'The AI service is not reachable',
        );
      }
      const payload = (await res.json().catch(() => null)) as
        (T & { error?: { code?: string; message?: string; details?: unknown } }) | null;
      if (!res.ok) {
        const e = payload?.error;
        // Upstream statuses are kept (429 rate limit, 503 not configured, 422 insufficient input...).
        const status = [400, 422, 429, 503, 504].includes(res.status) ? res.status : 502;
        const err = new AiServiceError(
          status,
          e?.code ?? 'AI_SERVICE_ERROR',
          e?.message ?? 'The AI service failed',
          e?.details,
        );
        const retry = res.headers.get('retry-after');
        if (retry) Object.assign(err, { retryAfter: retry });
        throw err;
      }
      if (!payload)
        throw new AiServiceError(
          502,
          'AI_INVALID_RESPONSE',
          'The AI service returned an invalid response',
        );
      return payload;
    },
  };
}
