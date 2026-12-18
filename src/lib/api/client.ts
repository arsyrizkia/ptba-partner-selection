const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3002/api";

const TOKEN_KEY = "ptba_access_token";
const REFRESH_KEY = "ptba_refresh_token";
const STORAGE_KEY = "ptba_auth_user";

interface ApiOptions {
  method?: string;
  body?: unknown;
  token?: string;
}

interface ApiError {
  error: string;
  status: number;
}

export class ApiClientError extends Error {
  status: number;
  code?: string;
  data?: Record<string, unknown>;
  constructor(message: string, status: number, code?: string, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
    this.name = "ApiClientError";
  }
}

let isRefreshing = false;
let refreshPromise: Promise<string | null> | null = null;

async function tryRefreshToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;

  const refreshToken = localStorage.getItem(REFRESH_KEY);
  if (!refreshToken) return null;

  // Deduplicate concurrent refresh calls
  if (isRefreshing && refreshPromise) {
    return refreshPromise;
  }

  isRefreshing = true;
  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });

      if (!res.ok) {
        return null;
      }

      const data = await res.json();
      localStorage.setItem(TOKEN_KEY, data.accessToken);
      localStorage.setItem(REFRESH_KEY, data.refreshToken);
      return data.accessToken as string;
    } catch {
      return null;
    } finally {
      isRefreshing = false;
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

/**
 * A working token after `usedToken` got a 401. A long form keeps the token it
 * was rendered with, so every later request in the same submit would refresh
 * again, hit the refresh rate limit and log the user out halfway. If the
 * session already has a newer token, use that one first.
 */
async function getNewerToken(usedToken: string): Promise<string | null> {
  const stored = typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY);
  if (stored && stored !== usedToken) return stored;
  return tryRefreshToken();
}

function forceLogout() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(STORAGE_KEY);
  window.location.href = "/login";
}

const RATE_LIMIT_RETRIES = 3;

// nginx rate-limits /api/ per IP and rejects the request before it reaches the
// API, so a 429 is safe to retry. Pages that fan out many requests at once
// would otherwise render as if the data did not exist. Auth endpoints are
// excluded: their 429 is a deliberate login-attempt limit.
async function fetchRetryingRateLimit(url: string, init: RequestInit): Promise<Response> {
  const retry = !url.includes("/auth/");
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    if (res.status !== 429 || !retry || attempt >= RATE_LIMIT_RETRIES) return res;
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt + Math.random() * 500));
  }
}

async function rawFetch<T>(path: string, options: ApiOptions): Promise<T> {
  const { method = "GET", body, token } = options;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetchRetryingRateLimit(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    // nginx error pages (e.g. 429, 502) are HTML, not JSON
    const errData = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiClientError(
      (errData.error as string) || "Terjadi kesalahan",
      res.status,
      errData.code as string | undefined,
      errData
    );
  }

  return (await res.json()) as T;
}

export async function api<T = unknown>(
  path: string,
  options: ApiOptions = {}
): Promise<T> {
  try {
    return await rawFetch<T>(path, options);
  } catch (err) {
    if (
      err instanceof ApiClientError &&
      err.status === 401 &&
      options.token &&
      !path.includes("/auth/refresh") &&
      !path.includes("/auth/login")
    ) {
      // Token expired — retry with a newer one
      const newToken = await getNewerToken(options.token);
      if (newToken) {
        try {
          return await rawFetch<T>(path, { ...options, token: newToken });
        } catch (retryErr) {
          if (!(retryErr instanceof ApiClientError) || retryErr.status !== 401) throw retryErr;
          // The stored token had expired too
          const refreshed = await tryRefreshToken();
          if (refreshed) return await rawFetch<T>(path, { ...options, token: refreshed });
        }
      }
      // Refresh failed — force logout
      forceLogout();
    }
    throw err;
  }
}

/**
 * Fetch with auto token refresh on 401. Use for raw fetch() calls
 * that bypass the api() wrapper (e.g. FormData uploads).
 */
export async function fetchWithAuth(
  url: string,
  options: RequestInit & { token: string }
): Promise<Response> {
  const { token, ...fetchOpts } = options;
  // Idempotent URL resolution: if the caller already prefixed with API_BASE
  // (or passed a full http URL), don't prepend again. Otherwise prefix.
  const resolvedUrl =
    url.startsWith("http") || url.startsWith(API_BASE + "/") || url === API_BASE
      ? url
      : `${API_BASE}${url}`;
  const doFetch = (t: string) =>
    fetchRetryingRateLimit(resolvedUrl, {
      ...fetchOpts,
      headers: { ...fetchOpts.headers as Record<string, string>, Authorization: `Bearer ${t}` },
    });

  const res = await doFetch(token);
  if (res.status === 401) {
    const newToken = await getNewerToken(token);
    if (newToken) {
      const retried = await doFetch(newToken);
      if (retried.status !== 401) return retried;
      // The stored token had expired too
      const refreshed = await tryRefreshToken();
      if (refreshed) return doFetch(refreshed);
    }
    forceLogout();
  }
  return res;
}

// Auth-specific helpers

export interface LoginResponse {
  message: string;
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    department: string;
    partnerId: string | null;
  };
}

export interface VerifyTokenResponse {
  name: string;
  email: string;
  department: string;
  role: string;
}

export interface ActivateResponse {
  message: string;
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    department: string;
  };
}

export interface CreateUserResponse {
  message: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    department: string;
    status: string;
    createdAt: string;
  };
  invitationToken: string;
  activationLink: string;
}

export interface ListUsersResponse {
  users: {
    id: string;
    name: string;
    email: string;
    role: string;
    department: string;
    status: string;
    partnerId: string | null;
    createdAt: string;
  }[];
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  companyName: string;
  companyCode: string;
  industry: string;
  businessOverview?: string;
  address?: string;
  indonesiaOfficeAddress?: string;
  phone?: string;
  companyDomain?: string;
  website?: string;
  npwp?: string;
  siup?: string;
  nib?: string;
  contactPerson?: string;
  contactPosition?: string;
  contactPhone?: string;
  contactEmail?: string;
}

export interface RegisterResponse {
  message: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    partner_id: string;
  };
  partner: {
    id: string;
    name: string;
    code: string;
  };
  verificationEmail: string;
}

export interface VerifyEmailResponse {
  message: string;
  email: string;
}

export interface ResendVerificationResponse {
  message: string;
}

export function authApi() {
  return {
    register: async (data: RegisterInput, logoFile?: File): Promise<RegisterResponse> => {
      if (logoFile) {
        const formData = new FormData();
        Object.entries(data).forEach(([key, value]) => {
          if (value !== undefined && value !== null) formData.append(key, String(value));
        });
        formData.append("logo", logoFile);
        const res = await fetch(`${API_BASE}/auth/register`, {
          method: "POST",
          body: formData,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: "Registration failed" }));
          throw new ApiClientError(err.error || "Registration failed", res.status);
        }
        return res.json();
      }
      return api<RegisterResponse>("/auth/register", {
        method: "POST",
        body: data,
      });
    },

    login: (email: string, password: string) =>
      api<LoginResponse>("/auth/login", {
        method: "POST",
        body: { email, password },
      }),

    verifyEmail: (token: string) =>
      api<VerifyEmailResponse>("/auth/verify-email", {
        method: "POST",
        body: { token },
      }),

    resendVerification: (email: string) =>
      api<ResendVerificationResponse>("/auth/resend-verification", {
        method: "POST",
        body: { email },
      }),

    verifyToken: (token: string) =>
      api<VerifyTokenResponse>(`/auth/verify-token?token=${encodeURIComponent(token)}`),

    activate: (token: string, password: string) =>
      api<ActivateResponse>("/auth/activate", {
        method: "POST",
        body: { token, password },
      }),

    createInternalUser: (
      data: { name: string; email: string; role: string; department?: string },
      token: string
    ) =>
      api<CreateUserResponse>("/auth/create-internal-user", {
        method: "POST",
        body: data,
        token,
      }),

    listUsers: (token: string) =>
      api<ListUsersResponse>("/auth/users", { token }),

    resendInvitation: (userId: string, token: string) =>
      api<{ message: string; activationLink: string }>(
        `/auth/users/${userId}/resend-invitation`,
        { method: "POST", token }
      ),

    deleteUser: (userId: string, token: string) =>
      api<{ message: string }>(`/auth/users/${userId}`, {
        method: "DELETE",
        token,
      }),

    refresh: (refreshToken: string) =>
      api<LoginResponse>("/auth/refresh", {
        method: "POST",
        body: { refreshToken },
      }),

    me: (token: string) =>
      api<{ user: LoginResponse["user"] }>("/auth/me", { token }),

    logout: (refreshToken: string, token: string) =>
      api("/auth/logout", {
        method: "POST",
        body: { refreshToken },
        token,
      }),

    changePassword: (currentPassword: string, newPassword: string, token: string) =>
      api<{ message: string }>("/auth/change-password", {
        method: "POST",
        body: { currentPassword, newPassword },
        token,
      }),
  };
}

// Partner API

export interface PartnerProfile {
  id: string;
  name: string;
  code: string;
  industry: string;
  business_overview: string | null;
  status: string;
  registration_date: string;
  address: string | null;
  indonesia_office_address: string | null;
  phone: string | null;
  company_domain: string | null;
  website: string | null;
  npwp: string | null;
  siup: string | null;
  nib: string | null;
  contact_person: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  logo_file_key: string | null;
  logo_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface UpdatePartnerInput {
  name?: string;
  business_overview?: string;
  address?: string;
  indonesia_office_address?: string;
  phone?: string;
  company_domain?: string;
  website?: string;
  npwp?: string;
  siup?: string;
  nib?: string;
  contact_person?: string;
  contact_phone?: string;
  contact_email?: string;
}

// Project API

export interface CreateProjectInput {
  name: string;
  type: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  phase1Deadline?: string;
  phase2Deadline?: string;
  phase2Config?: { part1Start?: string | null; part1End?: string | null; part2Start?: string | null; part2End?: string | null; part2Tentative?: boolean } | null;
  phase3Deadline?: string;
  requirements?: string[];
  requiredDocuments?: { documentTypeId: string; name?: string; phase?: string }[];
  phase1Documents?: { documentTypeId: string }[];
  phase2Documents?: { documentTypeId: string }[];
  phase3Documents?: { documentTypeId: string }[];
  picAssignments?: { role: string; userId: string; userName?: string }[];
  phasePics?: { phase: string; role: string; subcategory?: string; userId: string; userName?: string }[];
  ptbaDocuments?: { name: string; type: string }[];
  location?: string;
  capacityMw?: string;
  indicativeCapex?: string;
  npv?: string;
  der?: string;
  lifetime?: string;
  projectIrr?: string;
  equityIrr?: string;
  paybackPeriod?: string;
  wacc?: string;
  tariffLevelized?: string;
  bppValue?: string;
  bppLocation?: string;
  indicativeDisclaimer?: string;
}

export interface ProjectResponse {
  data: {
    id: string;
    name: string;
    type: string;
    status: string;
    [key: string]: unknown;
  };
}

export function projectApi(token: string) {
  return {
    create: (data: CreateProjectInput) =>
      api<ProjectResponse>("/projects", {
        method: "POST",
        body: data,
        token,
      }),

    list: () =>
      api<{ data: ProjectResponse["data"][] }>("/projects", { token }),

    getById: (id: string) =>
      api<{ data: ProjectResponse["data"] }>(`/projects/${id}`, { token }),

    publish: (id: string) =>
      api<ProjectResponse>(`/projects/${id}/publish`, { method: "POST", token }),

    openRegistration: (id: string) =>
      api<ProjectResponse>(`/projects/${id}/open-registration`, { method: "POST", token }),

    closeRegistration: (id: string) =>
      api<ProjectResponse>(`/projects/${id}/close-registration`, { method: "POST", token }),

    update: (id: string, data: Record<string, any>) =>
      api<ProjectResponse>(`/projects/${id}`, { method: "PUT", body: data, token }),

    updateRequirements: (id: string, requirements: string[]) =>
      api<ProjectResponse>(`/projects/${id}/requirements`, { method: "PUT", body: { requirements }, token }),

    updateRequiredDocuments: (id: string, documents: { documentTypeId: string; name?: string; phase: string }[]) =>
      api<ProjectResponse>(`/projects/${id}/required-documents`, { method: "PUT", body: { documents }, token }),

    delete: (id: string) =>
      api<{ message: string }>(`/projects/${id}`, { method: "DELETE", token }),
  };
}

// Negotiation API

export function negotiationApi(token: string) {
  return {
    get: (projectId: string) =>
      api<{ negotiation: import("@/lib/types").Negotiation }>(`/negotiations/${projectId}`, { token }),

    start: (projectId: string, applicationId: string) =>
      api<{ negotiation: import("@/lib/types").Negotiation }>(`/negotiations/${projectId}/start`, {
        method: "POST",
        body: { applicationId },
        token,
      }),

    submitMitraProposal: (
      projectId: string,
      data: {
        proposedValue: number;
        justification: string;
        costBreakdown?: import("@/lib/types").CostBreakdownItem[];
      }
    ) =>
      api<{ round: import("@/lib/types").NegotiationRound }>(`/negotiations/${projectId}/mitra-proposal`, {
        method: "POST",
        body: data,
        token,
      }),

    submitPTBAResponse: (
      projectId: string,
      data: { action: "accept" | "counter" | "reject"; counterValue?: number; notes: string }
    ) =>
      api<{ round: import("@/lib/types").NegotiationRound }>(`/negotiations/${projectId}/ptba-response`, {
        method: "POST",
        body: data,
        token,
      }),

    conclude: (projectId: string) =>
      api<{ negotiation: import("@/lib/types").Negotiation }>(`/negotiations/${projectId}/conclude`, {
        method: "POST",
        token,
      }),

    fail: (projectId: string, notes: string) =>
      api<{ negotiation: import("@/lib/types").Negotiation }>(`/negotiations/${projectId}/fail`, {
        method: "POST",
        body: { notes },
        token,
      }),
  };
}

// Document download helper — gets presigned URL from API and opens it
export async function downloadFromUrl(presignedUrl: string, fileName?: string, fileKey?: string): Promise<void> {
  // Use fetch + blob to control filename
  const response = await fetch(presignedUrl);
  if (!response.ok) {
    throw new Error(`Gagal mengunduh file (${response.status})`);
  }
  const blob = await response.blob();
  const keyForName = fileKey || presignedUrl.split("?")[0];
  const ext = keyForName.split(".").pop() || "pdf";
  const safeName = (fileName || keyForName.split("/").pop() || "document").replace(/[^a-zA-Z0-9_\-\s.]/g, "_");
  const downloadName = safeName.endsWith(`.${ext}`) ? safeName : `${safeName}.${ext}`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = downloadName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function downloadDocument(fileKey: string, token: string, fileName?: string): Promise<void> {
  try {
    const res = await api<{ url: string }>(`/documents/download/${encodeURIComponent(fileKey)}`, { token });
    if (res.url) {
      await downloadFromUrl(res.url, fileName, fileKey);
    }
  } catch (err) {
    // Keep legacy silent behavior for existing callers, but leave a trace
    console.error("downloadDocument failed:", fileKey, err);
  }
}

export async function sendDraftReminder(applicationId: string, token: string): Promise<{ sent: boolean; toEmail: string }> {
  return api<{ sent: boolean; toEmail: string }>(`/applications/${applicationId}/send-draft-reminder`, {
    method: "POST",
    token,
  });
}

export function partnerApi(token: string) {
  return {
    getById: (id: string) =>
      api<PartnerProfile>(`/partners/${id}`, { token }),

    update: (id: string, data: UpdatePartnerInput) =>
      api<PartnerProfile>(`/partners/${id}`, {
        method: "PUT",
        body: data,
        token,
      }),

    uploadLogo: async (id: string, file: File): Promise<PartnerProfile> => {
      const formData = new FormData();
      formData.append("logo", file);
      const res = await fetch(`${API_BASE}/partners/${id}/logo`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Upload failed" }));
        throw new ApiClientError(err.error || "Upload failed", res.status);
      }
      return res.json();
    },

    deleteLogo: (id: string) =>
      api<PartnerProfile>(`/partners/${id}/logo`, {
        method: "DELETE",
        token,
      }),
  };
}
