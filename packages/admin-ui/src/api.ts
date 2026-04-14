/**
 * API client for the ace-index admin REST API.
 */

const BASE = import.meta.env.DEV ? "" : "";

function authHeaders(): Record<string, string> {
    const token = localStorage.getItem("ace_token");
    if (token) return { Authorization: `Bearer ${token}` };
    return {};
}

async function request<T = any>(
    method: string,
    path: string,
    body?: unknown,
): Promise<T> {
    const res = await fetch(`${BASE}${path}`, {
        method,
        headers: {
            "Content-Type": "application/json",
            ...authHeaders(),
        },
        body: body ? JSON.stringify(body) : undefined,
    });

    if (res.status === 401) {
        localStorage.removeItem("ace_token");
        window.location.reload();
        throw new Error("Unauthorized");
    }

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data as T;
}

// ── Auth ──────────────────────────────────────────────────────

export async function verifyToken(token: string): Promise<boolean> {
    try {
        const res = await fetch(`${BASE}/api/auth/verify`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token }),
        });
        return res.ok;
    } catch {
        return false;
    }
}

export async function checkAuthRequired(): Promise<boolean> {
    try {
        const res = await fetch(`${BASE}/api/auth/verify`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
        });
        const data = await res.json();
        return !(res.ok && data.message === "No authentication required");
    } catch {
        return true;
    }
}

// ── Repos ─────────────────────────────────────────────────────

export const getRepos = () => request("GET", "/api/admin/repos");
export const addRepo = (gitUrl: string, branch?: string) =>
    request("POST", "/api/admin/repos", { gitUrl, branch });
export const deleteRepo = (repoId: string) =>
    request("DELETE", `/api/admin/repos/${repoId}`);

// ── Workspaces ────────────────────────────────────────────────

export const getWorkspaces = () => request("GET", "/api/admin/workspaces");
export const addWorkspace = (name: string, description?: string) =>
    request("POST", "/api/admin/workspaces", { name, description });
export const deleteWorkspace = (id: string) =>
    request("DELETE", `/api/admin/workspaces/${id}`);

// ── Jobs ──────────────────────────────────────────────────────

export const getJobs = () => request("GET", "/api/admin/jobs");
export const getJob = (sourceId: string) =>
    request("GET", `/api/admin/jobs/${sourceId}`);
export const startIndex = (sourceId: string, force = false) =>
    request("POST", `/api/admin/jobs/${sourceId}/start`, { force });
export const clearIndex = (sourceId: string) =>
    request("POST", `/api/admin/jobs/${sourceId}/clear`);

// ── Search ────────────────────────────────────────────────────

export const searchCode = (params: {
    repoId?: string;
    workspaceId?: string;
    query: string;
    limit?: number;
    extensionFilter?: string[];
}) => request("POST", "/api/admin/search", params);

// ── Config ────────────────────────────────────────────────────

export const getConfig = () => request("GET", "/api/admin/config");
export const updateConfig = (partial: Record<string, unknown>) =>
    request("PUT", "/api/admin/config", partial);

// ── System ────────────────────────────────────────────────────

export const getSystemInfo = () => request("GET", "/api/admin/system");
