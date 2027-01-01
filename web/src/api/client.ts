import type { ChallengeDetail, ChallengeItem, ChallengeSummary } from "@vochat/shared";
import type {
  AuthResponse,
  CatalogCollection,
  LevelCheck,
  RoadmapStation,
  LangCode,
  LexemeDetail,
  PackCatalog,
  PackChanges,
  PackInfo,
  PackPart,
  LexemeSummary,
  PullResponse,
  PushResponse,
  ContentReview,
  ReviewLexemeList,
  ReviewSummary,
  SeedJob,
  SeedOverview,
  UserProfile,
} from "@vochat/shared";

const BASE: string = import.meta.env.VITE_API_URL ?? "/api";

/** Vom Server gelieferte Pfade (z. B. Avatar-Links) liegen hinter der API-Basis. */
export const apiUrl = (path: string): string => (path.startsWith("/") ? BASE + path : path);

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Netzwerkfehler (offline) werden als ApiError mit Status 0 gemeldet. */
async function request<T>(path: string, init: { method?: string; body?: unknown; token?: string | null; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });
  } catch {
    throw new ApiError(0, "offline");
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, data.error ?? res.statusText);
  }
  // Bricht die Verbindung mitten in der Antwort ab, ist das ebenfalls „offline“.
  return (await res.json().catch(() => {
    throw new ApiError(0, "offline");
  })) as T;
}

/** Öffentliche Endpunkte (Wörterbuch, Katalog) brauchen kein Konto. */
export const api = {
  register: (input: { email: string; password: string; name: string; nativeLang: LangCode }) =>
    request<AuthResponse>("/auth/register", { method: "POST", body: input }),
  login: (input: { email: string; password: string }) => request<AuthResponse>("/auth/login", { method: "POST", body: input }),
  logout: (token: string) => request<{ ok: boolean }>("/auth/logout", { method: "POST", token }),
  me: (token: string) => request<UserProfile>("/me", { token, signal: AbortSignal.timeout(20_000) }),
  updateProfile: (token: string, body: unknown) => request<UserProfile>("/me", { method: "PATCH", body, token }),
  forgotPassword: (email: string) => request<{ ok: boolean }>("/auth/password/forgot", { method: "POST", body: { email } }),
  resetPassword: (token: string, password: string) =>
    request<{ ok: boolean }>("/auth/password/reset", { method: "POST", body: { token, password } }),

  push: (token: string, ops: { entity: string; row: unknown }[]) =>
    request<PushResponse>("/sync/push", { method: "POST", body: { ops }, token, signal: AbortSignal.timeout(60_000) }),
  pull: (token: string, since: number, limit = 500) =>
    request<PullResponse>(`/sync/changes?since=${since}&limit=${limit}`, { token, signal: AbortSignal.timeout(60_000) }),

  search: (lang: LangCode, q: string, native: LangCode) =>
    request<LexemeSummary[]>(`/dictionary/search?lang=${lang}&q=${encodeURIComponent(q)}&limit=8&native=${native}`),
  browse: (o: { lang: LangCode; native: LangCode; cefr?: string | null; q?: string; sort?: "rank" | "alpha" | "alpha_desc" | "level"; glossed?: boolean; offset: number; limit: number }) =>
    request<{ total: number; items: LexemeSummary[] }>(
      `/dictionary/browse?lang=${o.lang}&native=${o.native}${o.cefr ? `&cefr=${o.cefr}` : ""}${o.q ? `&q=${encodeURIComponent(o.q)}` : ""}&sort=${o.sort ?? "rank"}${o.glossed ? "&glossed=1" : ""}&limit=${o.limit}&offset=${o.offset}`,
    ),
  lexeme: (id: number, native: LangCode) => request<LexemeDetail>(`/dictionary/lexemes/${id}?native=${native}`),

  /** Wörterbuch-Pakete zum Laden auf das Gerät (Vertrag: packages/shared/src/packs.ts). */
  packs: {
    list: (native: LangCode) => request<PackInfo[]>(`/packs?native=${native}`),
    part: (lang: LangCode, part: number, native: LangCode, version: number, signal?: AbortSignal) =>
      request<PackPart>(`/packs/${lang}/parts/${part}?native=${native}&v=${version}`, { signal }),
    changes: (lang: LangCode, since: number, native: LangCode) => request<PackChanges>(`/packs/${lang}/changes?since=${since}&native=${native}`),
    catalog: (lang: LangCode, native: LangCode, signal?: AbortSignal) => request<PackCatalog>(`/packs/${lang}/catalog?native=${native}`, { signal }),
  },

  paths: (lang: LangCode) => request<CatalogCollection[]>(`/catalog/paths?lang=${lang}`),
  roadmap: (lang: LangCode) => request<RoadmapStation[]>(`/catalog/roadmap?lang=${lang}`),
  levels: (lang: LangCode, native: LangCode) => request<LevelCheck[]>(`/catalog/levels?lang=${lang}&native=${native}`),
  pathDetail: (id: string, native: LangCode) =>
    request<CatalogCollection>(`/catalog/paths/${encodeURIComponent(id)}?native=${native}`),
  publicCollections: (params: { kind?: string; mediaType?: string; q?: string; sort?: string; owner?: string; lang?: string }, token?: string | null) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
    return request<CatalogCollection[]>(`/catalog/collections${qs ? `?${qs}` : ""}`, { token });
  },
  /** `native`: Bedeutungen kommen möglichst in dieser Sprache (sonst die kuratierten mit ihrer Sprache). */
  publicCollection: (id: string, native: LangCode, token?: string | null) =>
    request<CatalogCollection & { myRating: number | null }>(`/catalog/collections/${encodeURIComponent(id)}?native=${native}`, { token }),
  rate: (token: string, id: string, difficulty: number) =>
    request<{ ok: boolean }>(`/catalog/collections/${encodeURIComponent(id)}/rating`, { method: "PUT", body: { difficulty }, token }),
};

export const community = {
  me: (token: string) =>
    request<{
      roles: { role: string; lang: string }[];
      contributions: Record<string, number>;
      reputation: { score: number; verifiedContributions: number; agreeingVotes: number; commentScore: number; expertActions: number };
    }>("/community/me", { token }),
  list: (token: string, params: { status?: string; lang?: string; mine?: boolean }) => {
    const qs = new URLSearchParams(
      Object.entries({ status: params.status, lang: params.lang, mine: params.mine ? "1" : undefined }).filter(([, v]) => v) as [string, string][],
    ).toString();
    return request<CommunityRow[]>(`/community/contributions${qs ? `?${qs}` : ""}`, { token });
  },
  submit: (token: string, payload: unknown) =>
    request<{ id: number; status: string }>("/community/contributions", { method: "POST", body: { payload }, token }),
  vote: (token: string, id: number, vote: "verify" | "reject") =>
    request<{ status: string }>(`/community/contributions/${id}/vote`, { method: "POST", body: { vote }, token }),
  decide: (token: string, id: number, decision: "verify" | "reject" | "revoke") =>
    request<{ status: string }>(`/community/contributions/${id}/decide`, { method: "POST", body: { decision }, token }),
  grant: (token: string, email: string, role: "admin" | "expert", lang: string | null) =>
    request<{ ok: boolean }>("/admin/roles", { method: "POST", body: { email, role, lang }, token }),
};

export interface CommunityRow {
  id: number;
  /** „translation“ gibt es nur noch bei früher gespeicherten Beiträgen (neue Vorschläge sind „sense“ mit Sprache). */
  kind: "lexeme" | "sense" | "example" | "translation" | "retract" | "pronunciation";
  lang: string;
  payload: Record<string, unknown>;
  status: "pending" | "verified" | "rejected" | "revoked";
  author: string;
  createdAt: number;
  decidedAt: number | null;
  decisionReason: string | null;
}

export interface FeedItem {
  type: "collection" | "contribution";
  userId: string;
  userName: string;
  at: number;
  title: string;
  detail: string;
}

export interface PersonRef {
  id: string;
  name: string;
  avatarUrl: string | null;
  isPrivate: boolean;
  canMessage: boolean;
}

export const media = {
  features: () => request<{ avatars: boolean; mediaDriver: string | null; mail: boolean }>("/features"),
  async uploadAvatar(token: string, file: Blob): Promise<UserProfile> {
    let res: Response;
    try {
      res = await fetch(`${BASE}/me/avatar`, {
        method: "PUT",
        headers: { authorization: `Bearer ${token}`, "content-type": file.type },
        body: file,
      });
    } catch {
      throw new ApiError(0, "offline");
    }
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(res.status, data.error ?? res.statusText);
    }
    return (await res.json()) as UserProfile;
  },
  removeAvatar: (token: string) => request<UserProfile>("/me/avatar", { method: "DELETE", token }),
};

export const social = {
  feed: (token: string) => request<FeedItem[]>("/social/feed", { token }),
  friends: (token: string) => request<PersonRef[]>("/social/friends", { token }),
  requests: (token: string) => request<{ friends: PersonRef[]; follows: PersonRef[] }>("/social/requests", { token }),
  search: (token: string, q: string) => request<PersonRef[]>(`/social/users?q=${encodeURIComponent(q)}`, { token }),
  follow: (token: string, id: string) => request<{ state: string }>(`/social/follow/${id}`, { method: "POST", token }),
  unfollow: (token: string, id: string) => request<{ state: string }>(`/social/follow/${id}`, { method: "DELETE", token }),
  followRespond: (token: string, id: string, action: "accept" | "decline") =>
    request<{ ok: boolean }>(`/social/follow-requests/${id}/${action}`, { method: "POST", token }),
  befriend: (token: string, id: string) => request<{ state: string }>(`/social/friends/${id}`, { method: "POST", token }),
  friendRespond: (token: string, id: string, action: "accept" | "decline") =>
    request<{ ok: boolean }>(`/social/friends/${id}/${action}`, { method: "POST", token }),
  unfriend: (token: string, id: string) => request<{ state: string }>(`/social/friends/${id}`, { method: "DELETE", token }),
};

export const people = {
  get: (id: string, token?: string | null) => request<PublicUserView>(`/users/${id}`, { token }),
};

export interface PublicUserView {
  id: string;
  name: string;
  avatarUrl: string | null;
  isPrivate: boolean;
  bio: string | null;
  stats: { followers: number; following: number; publicCollections: number; verifiedContributions: number } | null;
  score?: number | null;
  progress: { known: number; learning: number } | null;
  relation: { following: "none" | "requested" | "accepted"; followedBy: boolean; friend: "none" | "outgoing" | "incoming" | "accepted" };
  canMessage: boolean;
}

/** Wortextraktion ist lesend und funktioniert ohne Konto. `suggest`: für unbekannte Wörter mögliche Lesefehler vorschlagen. */
export const extract = (lang: LangCode, text: string, native: LangCode, suggest = false) =>
  request<import("@vochat/shared").ExtractResult>(`/dictionary/extract?native=${native}`, {
    method: "POST",
    body: { lang, text, ...(suggest ? { suggest } : {}) },
  });

/** Wörter zu Wörterbuch-Einträgen auflösen (Schlüssel -> Eintrag). Lesend, ohne Konto. */
export const resolveWords = (lang: LangCode, words: string[], native: LangCode) =>
  request<Record<string, LexemeSummary>>(`/dictionary/resolve?native=${native}`, { method: "POST", body: { lang, words } });

/** Mehrere Einträge auf einmal (zum Aktualisieren verknüpfter Karten). */
export const lexemesBatch = (ids: number[], native: LangCode) =>
  request<LexemeSummary[]>(`/dictionary/lexemes/batch?native=${native}`, { method: "POST", body: { ids } });

/* ---------- Gemeinsam lernen, Expertenprüfung, Kommentare ---------- */


export const challenges = {
  list: (token: string) => request<ChallengeSummary[]>("/challenges", { token }),
  weekly: (token: string, lang: string) => request<ChallengeDetail | null>(`/challenges/weekly?lang=${lang}`, { token }),
  get: (token: string, id: string) => request<ChallengeDetail>(`/challenges/${encodeURIComponent(id)}`, { token }),
  create: (token: string, body: { kind: "duel" | "group"; title: string; lang: string; items: ChallengeItem[]; days: number; invite: string[] }) =>
    request<{ id: string }>("/challenges", { method: "POST", body, token }),
  act: (token: string, id: string, action: "accept" | "decline" | "join" | "leave") =>
    request<{ ok: boolean }>(`/challenges/${encodeURIComponent(id)}/${action}`, { method: "POST", token }),
};

export interface ReviewEntry {
  id: number;
  lang: LangCode;
  lemma: string;
  pos: string | null;
  romanization: string | null;
  frequencyRank: number | null;
  status: "unreviewed" | "approved" | "needs_fix";
  reviewedBy: string | null;
  reviewedAt: number | null;
  suspicions: { reason: string; score: number }[];
  recordings: { id: number; url: string; speaker: string | null; status: string; createdAt: number }[];
  senses: { id: number; glossLang: string; gloss: string; source: string }[];
  examples: { id: number; text: string; translation: string | null; source: string }[];
}

export interface HistoryEntry {
  id: number;
  action: string;
  actor: { id: string; name: string } | null;
  details: Record<string, unknown> | null;
  at: number;
}

export const review = {
  queue: (token: string, lang: string, glossLang: string, filter: string, offset = 0, limit = 15) =>
    request<{ stats: { approved: number; needsFix: number; suspicious: number }; entries: ReviewEntry[] }>(
      `/review/queue?lang=${lang}&glossLang=${glossLang}&filter=${filter}&offset=${offset}&limit=${limit}`,
      { token },
    ),
  act: (token: string, lexemeId: number, body: Record<string, unknown>) =>
    request<{ ok: boolean; suspicious: number }>(`/review/lexemes/${lexemeId}`, { method: "POST", body, token }),
  history: (lexemeId: number) => request<HistoryEntry[]>(`/history/lexemes/${lexemeId}`),
  lexemes: (token: string, params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
    return request<ReviewLexemeList>(`/review/lexemes?${qs}`, { token });
  },
  content: (token: string, lang: string, glossLang: string) =>
    request<ContentReview[]>(`/review/content?lang=${lang}&glossLang=${glossLang}`, { token }),
  setContent: (token: string, body: Pick<ContentReview, "kind" | "itemId" | "status" | "note" | "hash"> & { lang: string; glossLang: string }) =>
    request<{ ok: boolean }>("/review/content", { method: "POST", body, token }),
  summary: (token: string, lang: string, glossLang: string) =>
    request<ReviewSummary>(`/review/summary?lang=${lang}&glossLang=${glossLang}`, { token }),
};

export interface CommentView {
  id: number;
  parentId: number | null;
  author: { id: string; name: string; avatarUrl: string | null } | null;
  body: string | null;
  createdAt: number;
  editedAt: number | null;
  score: number;
  myVote: number;
}

export const comments = {
  list: (token: string, target: string) => request<CommentView[]>(`/comments?target=${encodeURIComponent(target)}`, { token }),
  add: (token: string, target: string, body: string, parentId: number | null) =>
    request<{ id: number }>("/comments", { method: "POST", body: { target, body, parentId }, token }),
  vote: (token: string, id: number, value: -1 | 0 | 1) => request<{ ok: boolean }>(`/comments/${id}/vote`, { method: "POST", body: { value }, token }),
  remove: (token: string, id: number) => request<{ ok: boolean }>(`/comments/${id}`, { method: "DELETE", token }),
};

export interface NotificationView {
  kind: "friend_request" | "follow_request" | "new_follower" | "challenge_invite" | "comment_reply" | "comment_on_contribution" | "contribution_decided";
  at: number;
  actor: { id: string; name: string } | null;
  target: string | null;
  text: string;
}

export const notifications = {
  list: (token: string) => request<NotificationView[]>("/notifications", { token }),
};

export const recordings = {
  list: (lexemeId: number, token: string | null) =>
    request<{ recordings: import("@vochat/shared").AudioRecording[]; uploads: boolean }>(`/audio/lexemes/${lexemeId}`, { token }),
  remove: (token: string, id: number) => request<{ ok: boolean }>(`/audio/recordings/${id}`, { method: "DELETE", token }),
  /** Rohdaten hochladen (kein JSON). */
  upload: async (token: string, lexemeId: number, blob: Blob, durationMs: number) => {
    let res: Response;
    try {
      res = await fetch(apiUrl(`/audio/lexemes/${lexemeId}/recordings`), {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": blob.type || "application/octet-stream", "x-duration-ms": String(durationMs) },
        body: blob,
      });
    } catch {
      throw new ApiError(0, "offline");
    }
    if (!res.ok) throw new ApiError(res.status, ((await res.json().catch(() => ({}))) as { error?: string }).error ?? res.statusText);
    return (await res.json()) as import("@vochat/shared").AudioRecording;
  },
};

// ---- Chats zwischen Nutzern -------------------------------------------------

export interface ChatMemberView {
  id: string;
  name: string;
  avatarUrl: string | null;
  lastReadId: number;
}

export interface ConversationView {
  id: string;
  kind: "dm" | "group";
  title: string;
  members: ChatMemberView[];
  lastMessage: { id: number; authorId: string | null; preview: string; at: number } | null;
  unread: number;
  lastMessageAt: number;
  /** Fehlt in älteren zwischengespeicherten Listen; nur `false` sperrt das Schreiben. */
  canWrite?: boolean;
}

export interface ChatMessage {
  id: number;
  conversationId: string;
  authorId: string | null;
  kind: "text" | "image" | "voice";
  body: string;
  replyTo: { id: number; authorId: string | null; preview: string } | null;
  media: { url: string; type: string; width?: number; height?: number; durationMs?: number } | null;
  correction: { body: string; byId: string | null } | null;
  reactions: { emoji: string; count: number; mine: boolean }[];
  /** Sprache dieser Nachricht; null = nicht erkannt. Fehlt in älteren zwischengespeicherten Nachrichten. */
  lang?: LangCode | null;
  /** Von Hand gesetzt statt erkannt. */
  langManual?: boolean;
  /** Letzte Änderung nach dem Senden laut Server, 0 = nie. */
  changedAt?: number;
  createdAt: number;
  editedAt: number | null;
  deleted: boolean;
  clientId: string | null;
}

export const chat = {
  conversations: (token: string) => request<ConversationView[]>("/conversations", { token }),
  openDm: (token: string, userId: string) => request<{ id: string }>("/conversations", { method: "POST", body: { userId }, token }),
  createGroup: (token: string, title: string, members: string[]) =>
    request<{ id: string }>("/conversations", { method: "POST", body: { title, members }, token }),
  messages: (token: string, id: string, q: { before?: number; after?: number; changed?: number; ids?: number[]; limit?: number }) => {
    const p = new URLSearchParams();
    if (q.before !== undefined) p.set("before", String(q.before));
    if (q.after !== undefined) p.set("after", String(q.after));
    if (q.changed !== undefined) p.set("changed", String(q.changed));
    if (q.ids) p.set("ids", q.ids.join(","));
    p.set("limit", String(q.limit ?? 50));
    return request<ChatMessage[]>(`/conversations/${encodeURIComponent(id)}/messages?${p}`, { token });
  },
  send: (token: string, id: string, body: { body: string; replyTo?: number | null; clientId: string }) =>
    request<ChatMessage>(`/conversations/${encodeURIComponent(id)}/messages`, { method: "POST", body, token }),
  edit: (token: string, messageId: number, body: string) => request<ChatMessage>(`/messages/${messageId}`, { method: "PATCH", body: { body }, token }),
  /** `null`: wieder automatisch erkennen. */
  setLang: (token: string, messageId: number, lang: LangCode | null) =>
    request<ChatMessage>(`/messages/${messageId}/lang`, { method: "POST", body: { lang }, token }),
  remove: (token: string, messageId: number) => request<{ ok: boolean }>(`/messages/${messageId}`, { method: "DELETE", token }),
  react: (token: string, messageId: number, emoji: string) =>
    request<{ ok: boolean }>(`/messages/${messageId}/reactions`, { method: "POST", body: { emoji }, token }),
  correct: (token: string, messageId: number, body: string) =>
    request<{ ok: boolean }>(`/messages/${messageId}/correction`, { method: "POST", body: { body }, token }),
  read: (token: string, id: string, messageId: number) =>
    request<{ ok: boolean }>(`/conversations/${encodeURIComponent(id)}/read`, { method: "POST", body: { messageId }, token }),
  sendMedia: async (
    token: string,
    id: string,
    blob: Blob,
    q: { kind: "image" | "voice"; caption?: string; durationMs?: number; width?: number; height?: number; replyTo?: number | null; clientId: string },
  ) => {
    const p = new URLSearchParams({ kind: q.kind, clientId: q.clientId });
    if (q.caption) p.set("caption", q.caption);
    if (q.durationMs) p.set("durationMs", String(Math.round(q.durationMs)));
    if (q.width) p.set("width", String(q.width));
    if (q.height) p.set("height", String(q.height));
    if (q.replyTo) p.set("replyTo", String(q.replyTo));
    let res: Response;
    try {
      res = await fetch(apiUrl(`/conversations/${encodeURIComponent(id)}/media?${p}`), {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": blob.type || "application/octet-stream" },
        body: blob,
      });
    } catch {
      throw new ApiError(0, "offline");
    }
    if (!res.ok) throw new ApiError(res.status, ((await res.json().catch(() => ({}))) as { error?: string }).error ?? res.statusText);
    return (await res.json()) as ChatMessage;
  },
};

/** Unbekannte Wörter aus allen Chats, an denen man teilnimmt. */
export const unknownWords = (token: string, lang: LangCode, native: LangCode, stage: import("@vochat/shared").UnknownStage, offset: number, limit: number) =>
  request<import("@vochat/shared").UnknownWords>(`/usage/unknown?lang=${lang}&native=${native}&stage=${stage}&offset=${offset}&limit=${limit}`, { token });

/** Welche Wörter und Formen man selbst in Chats benutzt. `days` 0 = seit Beginn. */
export const usage = (token: string, lang: LangCode, native: LangCode, days: number) =>
  request<import("@vochat/shared").UsageStats>(`/usage?lang=${lang}&native=${native}&days=${days}`, { token });

export const pushApi = {
  key: (token: string) => request<{ key: string }>("/push/key", { token }),
  subscribe: (token: string, body: import("@vochat/shared").PushSubscribeInput) => request<{ ok: boolean }>("/push/subscriptions", { method: "POST", body, token }),
  unsubscribe: (token: string, endpoint: string) => request<{ ok: boolean }>("/push/unsubscribe", { method: "POST", body: { endpoint }, token }),
  test: (token: string, endpoint: string) => request<{ ok: boolean }>("/push/test", { method: "POST", body: { endpoint }, token }),
};

// ---- Admin -------------------------------------------------------------------

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  nativeLang: LangCode;
  createdAt: number;
  disabledAt: number | null;
  lastLoginAt: number | null;
  roles: { role: string; lang: string }[];
}

export interface MailStatus {
  enabled: boolean;
  driver: string | null;
  from: string | null;
}

export interface AdminStats {
  users: number;
  newLast7Days: number;
  disabled: number;
  admins: number;
  experts: Record<string, number>;
  mail: MailStatus;
}

export type { SeedJob, SeedOverview, SeedTaskInfo, ImportRun } from "@vochat/shared";

export type AdminFilter = "" | "admin" | "expert" | "disabled";

export const admin = {
  stats: (token: string) => request<AdminStats>("/admin/stats", { token }),
  users: (token: string, params: { q?: string; filter?: AdminFilter; offset?: number; limit?: number }) => {
    const qs = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== "")
        .map(([k, v]) => [k, String(v)]),
    ).toString();
    return request<{ total: number; users: AdminUser[] }>(`/admin/users${qs ? `?${qs}` : ""}`, { token });
  },
  update: (token: string, id: string, body: { disabled?: boolean; name?: string }) =>
    request<AdminUser>(`/admin/users/${encodeURIComponent(id)}`, { method: "PATCH", body, token }),
  remove: (token: string, id: string) => request<{ ok: boolean }>(`/admin/users/${encodeURIComponent(id)}`, { method: "DELETE", token }),
  grantRole: (token: string, id: string, role: "admin" | "expert", lang: string | null) =>
    request<{ roles: AdminUser["roles"] }>(`/admin/users/${encodeURIComponent(id)}/roles`, { method: "POST", body: { role, lang }, token }),
  revokeRole: (token: string, id: string, role: string, lang: string | null) =>
    request<{ roles: AdminUser["roles"] }>(`/admin/users/${encodeURIComponent(id)}/roles`, { method: "DELETE", body: { role, lang }, token }),
  sendPasswordReset: (token: string, id: string) =>
    request<{ ok: boolean }>(`/admin/users/${encodeURIComponent(id)}/password-reset`, { method: "POST", body: {}, token }),
  mail: (token: string) => request<MailStatus & { publicUrl: string }>("/admin/mail", { token }),
  verifyMail: (token: string) => request<{ ok: boolean; error?: string }>("/admin/mail/verify", { method: "POST", body: {}, token }),
  testMail: (token: string, to: string) => request<{ ok: boolean }>("/admin/mail/test", { method: "POST", body: { to }, token }),
  seeds: (token: string) => request<SeedOverview>("/admin/seeds", { token }),
  runSeed: (token: string, taskId: string, body: { force?: boolean } = {}) =>
    request<SeedJob>(`/admin/seeds/${encodeURIComponent(taskId)}/run`, { method: "POST", body, token }),
  seedJob: (token: string, id: string) => request<SeedJob>(`/admin/seeds/jobs/${encodeURIComponent(id)}`, { token }),
  /** Löscht die gesamte Datenbank; danach ist auch die eigene Sitzung beendet. */
  resetDatabase: (token: string, password: string) => request<{ ok: boolean; refilling: boolean }>("/admin/reset", { method: "POST", body: { password }, token }),
  /** Kurzlebiger signierter Link zum Herunterladen des Inhalts-Snapshots (Browser-Downloads senden keinen Token). */
  contentSnapshotLink: (token: string) => request<{ url: string }>("/admin/content-snapshot/link", { method: "POST", body: {}, token }),
};
