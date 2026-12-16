import { joinURL, withQuery, type QueryObject } from "ufo";
import { errorText } from "../host/bridge.ts";
import type { ErrorKind } from "./types.ts";

const TOKEN_TTL_MS = 45 * 60_000;
const REQUEST_TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  readonly kind: Exclude<ErrorKind, "" | "config">;
  readonly detail: string;

  constructor(kind: Exclude<ErrorKind, "" | "config">, detail: string) {
    super(detail || kind);
    this.kind = kind;
    this.detail = detail;
  }
}

export function classifyApiError(error: unknown): {
  kind: Exclude<ErrorKind, "" | "config">;
  detail: string;
} {
  if (error instanceof ApiError) return { kind: error.kind, detail: error.detail };
  return { kind: "connect", detail: errorText(error) };
}

export function originOf(value: string): string {
  const text = value.trim();
  if (!text || /^(?:javascript|data|file|vbscript|blob|mailto):/i.test(text)) return "";
  const hasProtocol = /^[a-z][a-z\d+\-.]*:\/\//i.test(text);
  let parsed: URL;
  try {
    parsed = new URL(hasProtocol ? text : `http://${text}`);
  } catch {
    return "";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
  if (!parsed.hostname || parsed.username || parsed.password) return "";
  return parsed.origin;
}

function awaitWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error("Aborted"));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new Error("Aborted"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

/** Single-pass timed JSON fetch that cancels unread/error bodies immediately to free host fetch slots. */
async function fetchJson<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<{ status: number; ok: boolean; data?: T }> {
  init.signal?.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort(init.signal?.reason);
  init.signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response | undefined;
  try {
    response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) {
      void response.body?.cancel?.().catch(() => {});
      return { status: response.status, ok: false };
    }
    const data = (await response.json()) as T;
    return { status: response.status, ok: true, data };
  } catch (error) {
    void response?.body?.cancel?.().catch(() => {});
    throw error;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener("abort", abort);
  }
}

type AuthState =
  | { status: "idle" }
  | { status: "authenticating"; promise: Promise<string>; gen: number }
  | { status: "ready"; token: string; expiresAt: number };

export interface BeszelCredentials {
  baseUrl: string;
  email: string;
  password: string;
}

/** PocketBase HTTP client with an explicit single-flight auth session state machine. */
export function createBeszelClient(getCredentials: () => BeszelCredentials) {
  let auth: AuthState = { status: "idle" };
  let sessionGen = 0;
  let sessionAbort = new AbortController();

  function reset(): void {
    sessionGen++;
    auth = { status: "idle" };
    sessionAbort.abort();
    sessionAbort = new AbortController();
  }

  function ensureToken(signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) return Promise.reject(signal.reason ?? new Error("Aborted"));
    if (auth.status === "ready" && Date.now() < auth.expiresAt) {
      return Promise.resolve(auth.token);
    }
    if (auth.status === "authenticating") {
      return awaitWithSignal(auth.promise, signal);
    }

    const gen = sessionGen;
    const authSignal = sessionAbort.signal;
    const { baseUrl, email, password } = getCredentials();
    // Shared login runs on its own timeout + sessionAbort so one caller aborting cannot poison peers.
    const promise = (async () => {
      const res = await fetchJson<{ token?: string }>(
        joinURL(baseUrl, "/api/collections/users/auth-with-password"),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identity: email, password }),
          signal: authSignal,
        },
      );
      if (res.status === 400 || res.status === 401) throw new ApiError("auth", "");
      if (!res.ok) throw new ApiError("http", `HTTP ${res.status}`);
      if (!res.data?.token) throw new ApiError("auth", "");
      if (gen === sessionGen) {
        auth = { status: "ready", token: res.data.token, expiresAt: Date.now() + TOKEN_TTL_MS };
      }
      return res.data.token;
    })().catch((err) => {
      if (gen === sessionGen && auth.status === "authenticating" && auth.gen === gen) {
        auth = { status: "idle" };
      }
      throw err;
    });
    // Prevent unhandled rejection when all callers abort before the shared login rejects.
    void promise.catch(() => {});

    auth = { status: "authenticating", promise, gen };
    return awaitWithSignal(promise, signal);
  }

  async function get<T>(path: string, query?: QueryObject, signal?: AbortSignal): Promise<T> {
    const { baseUrl } = getCredentials();
    const url = query ? withQuery(joinURL(baseUrl, path), query) : joinURL(baseUrl, path);
    const sessionSignal = sessionAbort.signal;
    const reqController = new AbortController();
    const onAbort = () =>
      reqController.abort(signal?.aborted ? signal.reason : sessionSignal.reason);
    sessionSignal.addEventListener("abort", onAbort, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });
    if (sessionSignal.aborted || signal?.aborted) onAbort();

    try {
      const send = (token: string) =>
        fetchJson<T>(url, {
          headers: { Authorization: `Bearer ${token}` },
          signal: reqController.signal,
        });

      let token = await ensureToken(reqController.signal);
      let res = await send(token);
      if (res.status === 401) {
        if (auth.status === "ready" && auth.token === token) auth = { status: "idle" };
        token = await ensureToken(reqController.signal);
        res = await send(token);
      }
      if (!res.ok) throw new ApiError("http", `HTTP ${res.status}`);
      return res.data as T;
    } finally {
      sessionSignal.removeEventListener("abort", onAbort);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  function optionalGet<T>(
    path: string,
    fallback: T,
    query?: QueryObject,
    signal?: AbortSignal,
  ): Promise<T> {
    return get<T>(path, query, signal).catch(() => fallback);
  }

  return { get, optionalGet, reset };
}

export type BeszelClient = ReturnType<typeof createBeszelClient>;
