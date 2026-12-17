import createClient from "openapi-fetch";
import type { paths } from "./schema";

export type { components, operations, paths } from "./schema";

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly requestId?: string;

  constructor(status: number, message: string, code?: string, requestId?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

type ClientOptions = {
  baseUrl?: string;
  credentials?: RequestCredentials;
  getToken?: () => string | null | undefined;
  onUnauthorized?: () => void | Promise<void>;
};

type RequestOptions = {
  method?: string;
  body?: unknown;
  headers?: HeadersInit;
  signal?: AbortSignal;
};

function authorize(headers: Headers, token?: string | null) {
  if (token && !headers.has("authorization")) {
    headers.set("authorization", `Bearer ${token}`);
  }
}

async function readError(response: Response): Promise<ApiError> {
  const details: unknown = await response.json().catch(() => null);
  const payload = details && typeof details === "object" ? details as Record<string, unknown> : {};
  return new ApiError(
    response.status,
    typeof payload.error === "string" ? payload.error : `Request failed (${response.status})`,
    typeof payload.code === "string" ? payload.code : undefined,
    typeof payload.requestId === "string" ? payload.requestId : response.headers.get("x-request-id") ?? undefined,
  );
}

export function createPocketApi(options: ClientOptions = {}) {
  const baseUrl = options.baseUrl?.replace(/\/+$/, "") ?? "";

  async function handleFailure(response: Response, sessionToken?: string | null): Promise<never> {
    if (response.status === 401 && sessionToken === options.getToken?.()) {
      await options.onUnauthorized?.();
    }
    throw await readError(response);
  }

  async function request<T>(path: string, init: RequestOptions = {}): Promise<T> {
    const headers = new Headers(init.headers);
    const token = options.getToken?.();
    authorize(headers, token);
    if (init.body !== undefined && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    const response = await fetch(baseUrl + path, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: options.credentials,
      signal: init.signal,
    });
    if (!response.ok) return handleFailure(response, token);
    if (response.status === 204 || response.status === 205 || response.headers.get("content-length") === "0") {
      return undefined as T;
    }
    return response.json() as Promise<T>;
  }

  const schema = createClient<paths>({ baseUrl, credentials: options.credentials });
  schema.use({
    onRequest({ request }) {
      authorize(request.headers, options.getToken?.());
      return request;
    },
    async onResponse({ request, response }) {
      if (!response.ok) {
        const authorization = request.headers.get("authorization");
        const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : undefined;
        await handleFailure(response, token);
      }
    },
  });

  return { request, schema };
}
