/**
 * Admin REST API routes for the browser management dashboard.
 *
 * All routes are mounted under /api/admin and protected by the same
 * authMiddleware used for the MCP endpoint.
 */
import { Router, Request, Response } from "express";
import { RepoRegistry } from "./repo-registry.js";
import { JobStore } from "./job-store.js";
import { WorkspaceStore } from "./workspace-store.js";
import { ConfigStore } from "./config-store.js";
import { ToolHandlers } from "./handlers.js";

export interface AdminRouteDeps {
    registry: RepoRegistry;
    jobStore: JobStore;
    workspaceStore: WorkspaceStore;
    configStore: ConfigStore;
    handlers: ToolHandlers;
    /** callback to reinitialize core services after config change */
    onConfigChange: (changed: string[]) => Promise<{ reloaded: boolean; message: string }>;
}

export function createAdminRouter(deps: AdminRouteDeps): Router {
    const router = Router();

    // ── Repos ──────────────────────────────────────────────────

    router.get("/repos", (_req: Request, res: Response) => {
        res.json({ repos: deps.registry.list() });
    });

    router.post("/repos", async (req: Request, res: Response) => {
        const { gitUrl, branch } = req.body as { gitUrl?: string; branch?: string };
        if (!gitUrl) {
            res.status(400).json({ error: "gitUrl is required" });
            return;
        }
        try {
            const result = await deps.handlers.handleRegisterRepo({ gitUrl, branch });
            res.json(result);
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    });

    router.delete("/repos/:repoId", async (req: Request, res: Response) => {
        const repoId = req.params.repoId as string;
        try {
            // Clear index first
            await deps.handlers.handleClearIndex({ repoId });
            // Then remove from registry
            await deps.registry.remove(repoId);
            res.json({ ok: true, message: `Repo ${repoId} removed` });
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    });

    // ── Workspaces ─────────────────────────────────────────────

    router.get("/workspaces", (_req: Request, res: Response) => {
        res.json({ workspaces: deps.workspaceStore.list() });
    });

    router.post("/workspaces", (req: Request, res: Response) => {
        const { name, description } = req.body as { name?: string; description?: string };
        if (!name) {
            res.status(400).json({ error: "name is required" });
            return;
        }
        try {
            const ws = deps.workspaceStore.register(name, description);
            res.status(201).json(ws);
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    });

    router.delete("/workspaces/:id", async (req: Request, res: Response) => {
        const wsId = req.params.id as string;
        try {
            await deps.handlers.handleClearIndex({ workspaceId: wsId });
            deps.workspaceStore.remove(wsId);
            res.json({ ok: true, message: `Workspace ${wsId} removed` });
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    });

    // ── Index Jobs ─────────────────────────────────────────────

    router.get("/jobs", (_req: Request, res: Response) => {
        // Return all jobs — combine repo & workspace sources
        const repos = deps.registry.list();
        const workspaces = deps.workspaceStore.list();
        const jobs: any[] = [];

        for (const repo of repos) {
            const job = deps.jobStore.get(repo.repoId);
            jobs.push({
                sourceId: repo.repoId,
                sourceType: "repo",
                sourceName: repo.gitUrl,
                ...(job || { status: "not_indexed" }),
            });
        }
        for (const ws of workspaces) {
            const job = deps.jobStore.get(ws.workspaceId);
            jobs.push({
                sourceId: ws.workspaceId,
                sourceType: "workspace",
                sourceName: ws.name,
                ...(job || { status: "not_indexed" }),
            });
        }

        res.json({ jobs });
    });

    router.post("/jobs/:sourceId/start", async (req: Request, res: Response) => {
        const sourceId = req.params.sourceId as string;
        const { force } = req.body as { force?: boolean };

        // Determine if it's a repo or workspace
        const isRepo = !!deps.registry.get(sourceId);
        const isWs = !!deps.workspaceStore.get(sourceId);

        if (!isRepo && !isWs) {
            res.status(404).json({ error: `Source not found: ${sourceId}` });
            return;
        }

        try {
            const args = isRepo
                ? { repoId: sourceId, force: !!force }
                : { workspaceId: sourceId, force: !!force };
            const result = await deps.handlers.handleStartIndex(args);
            res.json(result);
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    });

    router.post("/jobs/:sourceId/clear", async (req: Request, res: Response) => {
        const sourceId = req.params.sourceId as string;
        const isRepo = !!deps.registry.get(sourceId);
        const isWs = !!deps.workspaceStore.get(sourceId);

        if (!isRepo && !isWs) {
            res.status(404).json({ error: `Source not found: ${sourceId}` });
            return;
        }

        try {
            const args = isRepo ? { repoId: sourceId } : { workspaceId: sourceId };
            const result = await deps.handlers.handleClearIndex(args);
            res.json(result);
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    });

    router.get("/jobs/:sourceId", (req: Request, res: Response) => {
        const sourceId = req.params.sourceId as string;
        const job = deps.jobStore.get(sourceId);
        if (!job) {
            res.json({ sourceId, status: "not_indexed" });
            return;
        }
        res.json(job);
    });

    // ── Search ─────────────────────────────────────────────────

    router.post("/search", async (req: Request, res: Response) => {
        const { repoId, workspaceId, query, limit, extensionFilter } = req.body as {
            repoId?: string;
            workspaceId?: string;
            query?: string;
            limit?: number;
            extensionFilter?: string[];
        };

        if (!query) {
            res.status(400).json({ error: "query is required" });
            return;
        }
        if (!repoId && !workspaceId) {
            res.status(400).json({ error: "repoId or workspaceId is required" });
            return;
        }

        try {
            const result = await deps.handlers.handleSearchCode({
                repoId,
                workspaceId,
                query,
                limit: limit || 10,
                extensionFilter,
            });
            res.json(result);
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    });

    // ── Config ─────────────────────────────────────────────────

    router.get("/config", (_req: Request, res: Response) => {
        res.json({ config: deps.configStore.getMasked() });
    });

    router.put("/config", async (req: Request, res: Response) => {
        const partial = req.body as Record<string, unknown>;
        if (!partial || typeof partial !== "object") {
            res.status(400).json({ error: "Request body must be a JSON object" });
            return;
        }

        try {
            const changed = deps.configStore.update(partial as any);
            if (changed.length === 0) {
                res.json({ ok: true, changed: [], reloaded: false, message: "No changes" });
                return;
            }

            const reloadResult = await deps.onConfigChange(changed);
            res.json({
                ok: true,
                changed,
                ...reloadResult,
                config: deps.configStore.getMasked(),
            });
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    });

    // ── System Info ────────────────────────────────────────────

    router.get("/system", (_req: Request, res: Response) => {
        res.json({
            version: "0.1.0",
            uptime: process.uptime(),
            nodeVersion: process.version,
            memoryUsage: process.memoryUsage(),
            repos: deps.registry.list().length,
            workspaces: deps.workspaceStore.list().length,
        });
    });

    return router;
}
