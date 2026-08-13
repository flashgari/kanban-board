import { useAuthStore } from "./state/auth";
import type { Board, BoardDetail, Card, List, User } from "./types";

const BASE = "/api";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

async function refreshAccessToken(): Promise<string | null> {
  const { refreshToken, setAccessToken, clear } = useAuthStore.getState();
  if (!refreshToken) return null;

  const res = await fetch(`${BASE}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });
  if (!res.ok) {
    clear();
    return null;
  }
  const data = await res.json();
  setAccessToken(data.accessToken, data.refreshToken);
  return data.accessToken as string;
}

// Coalesce concurrent 401s into a single refresh call rather than firing
// one refresh request per in-flight request that happened to expire at
// the same moment.
let refreshPromise: Promise<string | null> | null = null;

async function request<T>(path: string, options: RequestInit = {}, allowRetry = true): Promise<T> {
  const { accessToken } = useAuthStore.getState();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const res = await fetch(`${BASE}${path}`, { ...options, headers });

  if (res.status === 401 && allowRetry) {
    if (!refreshPromise) {
      refreshPromise = refreshAccessToken().finally(() => {
        refreshPromise = null;
      });
    }
    const newToken = await refreshPromise;
    if (newToken) return request<T>(path, options, false);
  }

  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = await res.json();
      if (typeof body.error === "string") message = body.error;
    } catch {
      // response wasn't JSON; keep statusText
    }
    throw new ApiError(res.status, message);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  signup: (email: string, password: string) =>
    request<{ user: User; accessToken: string; refreshToken: string }>("/auth/signup", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  login: (email: string, password: string) =>
    request<{ user: User; accessToken: string; refreshToken: string }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  logout: (refreshToken: string) =>
    request<void>("/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken }) }),

  listBoards: () => request<{ boards: Board[] }>("/boards"),
  createBoard: (title: string) =>
    request<{ board: Board }>("/boards", { method: "POST", body: JSON.stringify({ title }) }),
  getBoard: (id: string) => request<{ board: BoardDetail }>(`/boards/${id}`),
  deleteBoard: (id: string) => request<void>(`/boards/${id}`, { method: "DELETE" }),

  createList: (boardId: string, title: string) =>
    request<{ list: List }>(`/boards/${boardId}/lists`, { method: "POST", body: JSON.stringify({ title }) }),
  updateList: (listId: string, patch: Partial<{ title: string; beforeId: string | null; afterId: string | null }>) =>
    request<{ list: List }>(`/lists/${listId}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteList: (listId: string) => request<void>(`/lists/${listId}`, { method: "DELETE" }),

  createCard: (listId: string, title: string) =>
    request<{ card: Card }>(`/lists/${listId}/cards`, { method: "POST", body: JSON.stringify({ title }) }),
  updateCard: (
    cardId: string,
    patch: Partial<{ title: string; description: string; listId: string; beforeId: string | null; afterId: string | null }>
  ) => request<{ card: Card }>(`/cards/${cardId}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteCard: (cardId: string) => request<void>(`/cards/${cardId}`, { method: "DELETE" }),
};
