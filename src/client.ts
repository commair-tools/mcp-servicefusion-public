import { ServiceFusionAuth, getAuth } from "./auth.js";

export interface PaginationInfo {
  totalCount: number;
  pageCount: number;
  currentPage: number;
  perPage: number;
}

export interface RateLimitState {
  limit: number;
  remaining: number;
  resetAt: number;
}

export interface ApiResponse<T = unknown> {
  data: T;
  pagination: PaginationInfo | null;
  rateLimit: RateLimitState;
}

export class ServiceFusionApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly responseBody: string,
    public readonly endpoint: string,
  ) {
    super(
      `Service Fusion API error ${statusCode} on ${endpoint}: ${responseBody}`,
    );
    this.name = "ServiceFusionApiError";
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ClientConfig {
  baseUrl?: string;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  rateLimitThreshold?: number;
}

export class ServiceFusionClient {
  private auth: ServiceFusionAuth;
  private baseUrl: string;
  private maxRetries: number;
  private retryBaseDelayMs: number;
  private rateLimitThreshold: number;
  private rateLimit: RateLimitState = {
    limit: 60,
    remaining: 60,
    resetAt: 0,
  };

  constructor(auth: ServiceFusionAuth, config?: ClientConfig) {
    this.auth = auth;
    this.baseUrl =
      config?.baseUrl ??
      process.env.SF_API_BASE_URL ??
      "https://api.servicefusion.com/v1";
    this.maxRetries = config?.maxRetries ?? 3;
    this.retryBaseDelayMs = config?.retryBaseDelayMs ?? 1000;
    this.rateLimitThreshold = config?.rateLimitThreshold ?? 5;
  }

  async get<T = unknown>(
    path: string,
    params?: Record<string, string>,
  ): Promise<ApiResponse<T>> {
    // SF API hangs on /jobs list queries without a sort param (as of 2026-04-09).
    // Default to -start_date for any /jobs list request missing an explicit sort.
    if (path === "jobs" && params && !params.sort) {
      params = { ...params, sort: "-start_date" };
    }
    return this.request<T>("GET", path, { params });
  }

  async post<T = unknown>(
    path: string,
    body: unknown,
  ): Promise<ApiResponse<T>> {
    return this.request<T>("POST", path, { body });
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    options?: { params?: Record<string, string>; body?: unknown },
  ): Promise<ApiResponse<T>> {
    await this.waitForRateLimit();

    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const accessToken = await this.auth.getAccessToken();
      const url = this.buildUrl(path, options?.params, accessToken);

      const fetchOptions: RequestInit = {
        method,
        headers: {
          Accept: "application/json",
          ...(method === "POST"
            ? { "Content-Type": "application/json" }
            : {}),
        },
        ...(options?.body ? { body: JSON.stringify(options.body) } : {}),
      };

      let response: Response;
      try {
        response = await fetch(url, fetchOptions);
      } catch (err) {
        lastError =
          err instanceof Error ? err : new Error(String(err));
        console.error(
          `Network error on ${method} ${path} (attempt ${attempt + 1}/${this.maxRetries + 1}): ${lastError.message}`,
        );
        if (attempt < this.maxRetries) {
          await sleep(this.retryBaseDelayMs * Math.pow(2, attempt));
          continue;
        }
        throw lastError;
      }

      this.updateRateLimitState(response.headers);

      if (response.ok) {
        const raw = await response.json();
        // Service Fusion wraps list responses in { items: [...] }
        const data = (
          raw != null &&
          typeof raw === "object" &&
          "items" in raw &&
          Array.isArray((raw as Record<string, unknown>).items)
            ? (raw as Record<string, unknown>).items
            : raw
        ) as T;
        const pagination = this.extractPagination(response.headers);
        return { data, pagination, rateLimit: { ...this.rateLimit } };
      }

      if (response.status === 429) {
        const resetWait = Math.max(
          this.rateLimit.resetAt - Date.now(),
          this.retryBaseDelayMs * Math.pow(2, attempt),
        );
        const jitter = Math.random() * 500;
        console.error(
          `Rate limited (429) on ${path}. Waiting ${Math.round(resetWait + jitter)}ms (attempt ${attempt + 1}/${this.maxRetries + 1})`,
        );
        await sleep(resetWait + jitter);
        continue;
      }

      if (response.status === 401 && attempt === 0) {
        console.error("401 on " + path + " — refreshing token and retrying");
        this.auth.invalidateToken();
        continue;
      }

      const errorBody = await response.text();
      throw new ServiceFusionApiError(response.status, errorBody, path);
    }

    throw (
      lastError ?? new Error(`Request to ${path} failed after max retries`)
    );
  }

  private buildUrl(
    path: string,
    params?: Record<string, string>,
    accessToken?: string,
  ): string {
    // Strip leading slash so URL resolves relative to baseUrl path, not origin
    const cleanPath = path.startsWith("/") ? path.slice(1) : path;
    const url = new URL(cleanPath, this.baseUrl + "/");

    if (accessToken) {
      url.searchParams.set("access_token", accessToken);
    }

    if (params) {
      for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, value);
      }
    }

    return url.toString();
  }

  private updateRateLimitState(headers: Headers): void {
    const limit = headers.get("X-Rate-Limit-Limit");
    const remaining = headers.get("X-Rate-Limit-Remaining");
    const reset = headers.get("X-Rate-Limit-Reset");

    if (limit) this.rateLimit.limit = parseInt(limit, 10);
    if (remaining) this.rateLimit.remaining = parseInt(remaining, 10);
    if (reset) this.rateLimit.resetAt = parseInt(reset, 10) * 1000; // epoch seconds -> ms
  }

  private async waitForRateLimit(): Promise<void> {
    if (this.rateLimit.remaining <= this.rateLimitThreshold) {
      const waitMs = this.rateLimit.resetAt - Date.now();
      if (waitMs > 0) {
        console.error(
          `Rate limit near threshold (${this.rateLimit.remaining} remaining). Waiting ${Math.round(waitMs)}ms for reset.`,
        );
        await sleep(waitMs);
      }
    }
  }

  private extractPagination(headers: Headers): PaginationInfo | null {
    const totalCount = headers.get("X-Pagination-Total-Count");
    if (!totalCount) return null;

    return {
      totalCount: parseInt(totalCount, 10),
      pageCount: parseInt(
        headers.get("X-Pagination-Page-Count") ?? "0",
        10,
      ),
      currentPage: parseInt(
        headers.get("X-Pagination-Current-Page") ?? "1",
        10,
      ),
      perPage: parseInt(
        headers.get("X-Pagination-Per-Page") ?? "10",
        10,
      ),
    };
  }
}

let clientInstance: ServiceFusionClient | null = null;

export function getClient(): ServiceFusionClient {
  if (!clientInstance) {
    clientInstance = new ServiceFusionClient(getAuth());
  }
  return clientInstance;
}
