interface FetchWithErrorOptions extends RequestInit {
  timeout?: number;
}

async function safeJsonParse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type");
  const isJson = contentType?.includes("application/json");
  const text = await response.text();

  if (!text || text.trim() === "") {
    throw new Error(`Empty response received (Content-Type: ${contentType})`);
  }

  try {
    return JSON.parse(text);
  } catch {
    if (isJson) {
      throw new Error(
        `Invalid JSON response from server (Content-Type: ${contentType})`,
      );
    }

    const preview = text.substring(0, 200);
    throw new Error(
      `Non-JSON response received (Content-Type: ${contentType || "unknown"}). ` +
        `Preview: ${preview}${text.length > 200 ? "..." : ""}`,
    );
  }
}

export function extractErrorMessage(
  error: unknown,
  fallback = "Unknown Error",
): string {
  if (error == null) {
    return fallback;
  }

  if (error instanceof Error) {
    return error.message || fallback;
  }

  if (typeof error === "string") {
    return error.trim() || fallback;
  }

  if (typeof error === "object") {
    const errorObj = error as Record<string, unknown>;

    if (errorObj.message) {
      if (Array.isArray(errorObj.message)) {
        const messages = errorObj.message.filter((m) => typeof m === "string");
        if (messages.length > 0) {
          return messages.join(", ");
        }
      }

      if (typeof errorObj.message === "string" && errorObj.message.trim()) {
        return errorObj.message;
      }
    }

    if (Array.isArray(errorObj.errors) && errorObj.errors.length > 0) {
      const firstError = errorObj.errors[0];
      if (firstError && typeof firstError === "object") {
        const zodError = firstError as Record<string, unknown>;
        const path = Array.isArray(zodError.path)
          ? zodError.path.join(".")
          : "field";
        const message = zodError.message || "validation error";
        return `${path}: ${message}`;
      }
    }

    if (errorObj.error && typeof errorObj.error === "object") {
      const nestedError = errorObj.error as Record<string, unknown>;

      if (
        "message" in nestedError &&
        typeof nestedError.message === "string" &&
        nestedError.message.trim()
      ) {
        return nestedError.message;
      }
    }

    if (typeof errorObj.error === "string" && errorObj.error.trim()) {
      return errorObj.error;
    }

    try {
      const stringified = JSON.stringify(errorObj);
      if (stringified && stringified !== "{}" && stringified !== "[]") {
        return stringified;
      }
    } catch {}
  }

  if (typeof error === "number" || typeof error === "boolean") {
    return String(error);
  }

  return fallback;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly isTimeout = false,
  ) {
    super(message);
    this.name = "ApiError";
  }

  get isTransient(): boolean {
    return (
      this.isTimeout ||
      this.status === null ||
      this.status === 429 ||
      this.status >= 500
    );
  }
}

const DEFAULT_TIMEOUT_MS = 10_000;

export async function fetchWithError<T>(
  url: string,
  options: RequestInit & { timeout?: number } = {},
): Promise<T> {
  const {
    timeout = DEFAULT_TIMEOUT_MS,
    signal,
    headers,
    ...fetchOptions
  } = options;
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener("abort", onExternalAbort, { once: true });

  const timer = setTimeout(() => controller.abort(), timeout);

  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has("Content-Type")) {
    mergedHeaders.set("Content-Type", "application/json");
  }

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      headers: mergedHeaders,
      credentials: "include",
      signal: controller.signal,
    });

    if (!response.ok) {
      const fallback = `HTTP ${response.status}: ${response.statusText}`;
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const body = await response.json().catch(() => null);
        throw new ApiError(
          extractErrorMessage(body, fallback),
          response.status,
        );
      }
      throw new ApiError(fallback, response.status);
    }

    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new ApiError(
        `Request timeout: The request to ${url} timed out after ${timeout}ms`,
        null,
        true,
      );
    }
    throw new ApiError(
      extractErrorMessage(err, "Network request failed"),
      null,
      false,
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}
