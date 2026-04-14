#!/usr/bin/env node

/**
 * ace-index — Remote HTTP MCP server for code indexing and semantic search.
 *
 * Exposes MCP tools over Streamable HTTP transport at POST /mcp.
 * All state lives on a persistent volume (ACE_DATA_DIR), not ~/.context.
 *
 * Transport correctness note:
 *   StreamableHTTPServerTransport.handleRequest() wires the transport to a
 *   Server via connect(). Because Protocol.connect() overwrites this._transport
 *   on a shared Server instance, concurrent requests would cross-wire responses.
 *   Fix: create a fresh Server + transport pair per HTTP request (stateless mode).
 */

import express from "express";
import * as path from "path";
import { fileURLToPath } from "url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
    ListToolsRequestSchema,
    CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { Context, MilvusVectorDatabase } from "@zilliz/claude-context-core";

import { loadConfig, logConfig } from "./config.js";
import { createEmbedding } from "./embedding.js";
import { RepoRegistry } from "./repo-registry.js";
import { JobStore } from "./job-store.js";
import { WorkspaceStore } from "./workspace-store.js";
import { ToolHandlers } from "./handlers.js";
import { ConfigStore } from "./config-store.js";
import { createAdminRouter } from "./admin-routes.js";

// ── Tool definitions ──────────────────────────────────────────

const TOOL_DEFINITIONS = [
    {
        name: "register_repo",
        description:
            "Register a Git repository for indexing. The server clones (or pulls) the repo and returns a repoId for subsequent operations.",
        inputSchema: {
            type: "object" as const,
            properties: {
                gitUrl: {
                    type: "string",
                    description: "Git clone URL (HTTPS or SSH)",
                },
                branch: {
                    type: "string",
                    description: "Branch to track (default: auto-detected from remote HEAD)",
                },
            },
            required: ["gitUrl"],
        },
    },
    {
        name: "register_workspace",
        description:
            "Register a local workspace for indexing. Files are uploaded via the sync HTTP API (PUT /workspaces/:id/files). Returns a workspaceId.",
        inputSchema: {
            type: "object" as const,
            properties: {
                name: {
                    type: "string",
                    description: "Human-readable workspace name (e.g. 'my-project')",
                },
                description: {
                    type: "string",
                    description: "Optional description",
                },
            },
            required: ["name"],
        },
    },
    {
        name: "start_index",
        description:
            "Start (or restart) indexing for a registered repository or workspace. Indexing runs in the background — use get_index_status to track progress.",
        inputSchema: {
            type: "object" as const,
            properties: {
                repoId: {
                    type: "string",
                    description: "Repository ID returned by register_repo",
                },
                workspaceId: {
                    type: "string",
                    description: "Workspace ID returned by register_workspace",
                },
                force: {
                    type: "boolean",
                    description: "Force re-indexing even if already indexed",
                    default: false,
                },
            },
        },
    },
    {
        name: "search_code",
        description:
            "Semantic search within an indexed repository or workspace. Use natural language queries to find relevant code.",
        inputSchema: {
            type: "object" as const,
            properties: {
                repoId: {
                    type: "string",
                    description: "Repository ID to search in",
                },
                workspaceId: {
                    type: "string",
                    description: "Workspace ID to search in",
                },
                query: {
                    type: "string",
                    description: "Natural language search query",
                },
                limit: {
                    type: "number",
                    description: "Maximum results to return (default: 10, max: 50)",
                    default: 10,
                    maximum: 50,
                },
                extensionFilter: {
                    type: "array",
                    items: { type: "string" },
                    description: "Filter by file extensions, e.g. ['.ts', '.py']",
                },
            },
            required: ["query"],
        },
    },
    {
        name: "get_index_status",
        description:
            "Check the indexing status and progress for a repository or workspace.",
        inputSchema: {
            type: "object" as const,
            properties: {
                repoId: {
                    type: "string",
                    description: "Repository ID to check",
                },
                workspaceId: {
                    type: "string",
                    description: "Workspace ID to check",
                },
            },
        },
    },
    {
        name: "clear_index",
        description:
            "Clear the search index for a repository or workspace. Does not remove cloned repo files or uploaded workspace files.",
        inputSchema: {
            type: "object" as const,
            properties: {
                repoId: {
                    type: "string",
                    description: "Repository ID to clear",
                },
                workspaceId: {
                    type: "string",
                    description: "Workspace ID to clear",
                },
            },
        },
    },
];

// ── MCP Server factory ────────────────────────────────────────
//
// A new Server+Transport pair is created for EVERY request. This avoids the
// concurrent-request transport collision caused by Protocol.connect() mutating
// this._transport on a shared Server instance.

function makeMcpServer(handlers: ToolHandlers): Server {
    const server = new Server(
        { name: "ace-index", version: "0.1.0" },
        { capabilities: { tools: {} } },
    );

    server.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: TOOL_DEFINITIONS,
    }));

    server.setRequestHandler(CallToolRequestSchema, async (request) => {
        const { name, arguments: args } = request.params;
        const a = (args ?? {}) as Record<string, unknown>;

        switch (name) {
            case "register_repo":
                return await handlers.handleRegisterRepo(a);
            case "register_workspace":
                return await handlers.handleRegisterWorkspace(a);
            case "start_index":
                return await handlers.handleStartIndex(a);
            case "search_code":
                return await handlers.handleSearchCode(a);
            case "get_index_status":
                return await handlers.handleGetIndexStatus(a);
            case "clear_index":
                return await handlers.handleClearIndex(a);
            default:
                return {
                    content: [{ type: "text" as const, text: `Unknown tool: ${name}` }],
                    isError: true,
                };
        }
    });

    return server;
}

// ── Bootstrap ─────────────────────────────────────────────────

async function main() {
    const cfg = loadConfig();
    logConfig(cfg);

    // ── Config store (persistent layer) ───────────────────────
    const configStore = new ConfigStore(cfg.dataDir);
    configStore.load();

    // ── Core services ──────────────────────────────────────────
    let embedding = createEmbedding(cfg);
    let vectorDatabase = new MilvusVectorDatabase({
        address: cfg.milvusAddress,
        ...(cfg.milvusToken && { token: cfg.milvusToken }),
    });
    let context = new Context({ embedding, vectorDatabase });

    // ── State stores ───────────────────────────────────────────
    const registry = new RepoRegistry(cfg.dataDir);
    registry.load();

    const jobStore = new JobStore(cfg.dataDir);
    jobStore.load();

    const workspaceStore = new WorkspaceStore(cfg.dataDir);
    workspaceStore.load();

    let handlers = new ToolHandlers(context, registry, jobStore, workspaceStore);

    // ── Config reload callback ────────────────────────────────
    async function onConfigChange(changed: string[]): Promise<{ reloaded: boolean; message: string }> {
        const needsReload = changed.some((k) =>
            ["embeddingProvider", "embeddingModel", "openaiApiKey", "openaiBaseUrl",
             "voyageaiApiKey", "geminiApiKey", "geminiBaseUrl", "ollamaModel",
             "ollamaHost", "milvusAddress", "milvusToken"].includes(k)
        );

        if (!needsReload) {
            return { reloaded: false, message: "Config saved. No core service reload needed." };
        }

        try {
            const eff = configStore.getEffective();
            const newCfg = { ...cfg, ...eff };
            embedding = createEmbedding(newCfg as any);
            vectorDatabase = new MilvusVectorDatabase({
                address: newCfg.milvusAddress,
                ...(newCfg.milvusToken && { token: newCfg.milvusToken }),
            });
            context = new Context({ embedding, vectorDatabase });
            handlers = new ToolHandlers(context, registry, jobStore, workspaceStore);
            console.log("[ACE] Core services reloaded after config change");
            return { reloaded: true, message: "Config saved and core services reloaded." };
        } catch (e: any) {
            console.error("[ACE] Failed to reload core services:", e);
            return { reloaded: false, message: `Config saved but reload failed: ${e.message}. Restart recommended.` };
        }
    }

    // ── Express HTTP server ────────────────────────────────────
    const app = express();
    app.use(express.json({ limit: '50mb' }));

    // ── CORS (allow admin dashboard dev server) ───────────────
    app.use((_req, res, next) => {
        res.header("Access-Control-Allow-Origin", "*");
        res.header("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
        res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
        if (_req.method === "OPTIONS") {
            res.sendStatus(204);
            return;
        }
        next();
    });

    // ── Health check ───────────────────────────────────────────
    app.get("/health", (_req, res) => {
        res.json({ status: "ok", version: "0.1.0" });
    });

    // ── Auth middleware ────────────────────────────────────────
    const authMiddleware: express.RequestHandler = (req, res, next) => {
        // Read token from config store (supports runtime changes)
        const token = configStore.get("authToken") || cfg.authToken;
        if (!token) return next();
        const authHeader = req.headers.authorization;
        if (!authHeader || authHeader !== `Bearer ${token}`) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        next();
    };

    // ── Admin API ─────────────────────────────────────────────
    const adminRouter = createAdminRouter({
        registry, jobStore, workspaceStore, configStore, handlers, onConfigChange,
    });
    app.use("/api/admin", authMiddleware, adminRouter);

    // ── MCP endpoint (per-request Server+Transport) ────────────
    app.post("/mcp", authMiddleware, async (req, res) => {
        try {
            const server = makeMcpServer(handlers);
            const transport = new StreamableHTTPServerTransport({
                sessionIdGenerator: undefined, // stateless
            });
            await server.connect(transport);
            await transport.handleRequest(req as any, res as any, req.body);
        } catch (e: any) {
            console.error(`[MCP] Error handling request:`, e);
            if (!res.headersSent) {
                res.status(500).json({ error: "Internal server error" });
            }
        }
    });

    app.get("/mcp", (_req, res) => {
        res.status(405).json({ error: "Use POST for stateless Streamable HTTP." });
    });
    app.delete("/mcp", (_req, res) => {
        res.status(405).json({ error: "Stateless mode — no sessions to delete." });
    });

    // ── Workspace sync HTTP API ────────────────────────────────
    //
    // These endpoints allow local ace-sync clients to push file changes so
    // the workspace directory on the server mirrors the client's checkout.
    //
    // Flow:
    //   1. POST   /workspaces                      — create/register workspace
    //   2. POST   /workspaces/:id/sync/start        — begin a sync session (optional)
    //   3. PUT    /workspaces/:id/files             — upsert files
    //   4. DELETE /workspaces/:id/files             — remove deleted files
    //   5. POST   /workspaces/:id/sync/complete     — finalize (trigger re-index)

    // POST /workspaces — create workspace
    app.post("/workspaces", authMiddleware, (req, res) => {
        try {
            const { name, description } = req.body as { name?: string; description?: string };
            if (!name) {
                res.status(400).json({ error: "name is required" });
                return;
            }
            const ws = workspaceStore.register(name, description);
            res.status(201).json({ workspaceId: ws.workspaceId, name: ws.name, localPath: ws.localPath });
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    });

    // GET /workspaces — list workspaces
    app.get("/workspaces", authMiddleware, (_req, res) => {
        res.json({ workspaces: workspaceStore.list() });
    });

    // POST /workspaces/:id/sync/start — signal start of sync (no-op for now, reserved)
    app.post("/workspaces/:id/sync/start", authMiddleware, (req, res) => {
        const wsId = req.params.id as string;
        const ws = workspaceStore.get(wsId);
        if (!ws) {
            res.status(404).json({ error: `Workspace not found: ${wsId}` });
            return;
        }
        res.json({ ok: true, workspaceId: ws.workspaceId, message: "Sync session started" });
    });

    // PUT /workspaces/:id/files — upload / upsert one or more files
    // Body: { files: Array<{ path: string, content: string }> }
    app.put("/workspaces/:id/files", authMiddleware, (req, res) => {
        const wsId = req.params.id as string;
        const ws = workspaceStore.get(wsId);
        if (!ws) {
            res.status(404).json({ error: `Workspace not found: ${wsId}` });
            return;
        }

        const { files } = req.body as { files?: Array<{ path: string; content: string }> };
        if (!Array.isArray(files) || files.length === 0) {
            res.status(400).json({ error: "files array is required and must be non-empty" });
            return;
        }

        const errors: string[] = [];
        for (const f of files) {
            if (!f.path || typeof f.content !== 'string') {
                errors.push(`Invalid entry: ${JSON.stringify(f)}`);
                continue;
            }
            try {
                workspaceStore.upsertFile(wsId, f.path, f.content);
            } catch (e: any) {
                errors.push(`${f.path}: ${e.message}`);
            }
        }

        if (errors.length > 0) {
            res.status(207).json({ ok: false, errors });
        } else {
            res.json({ ok: true, upserted: files.length });
        }
    });

    // DELETE /workspaces/:id/files — remove deleted files from workspace
    // Body: { paths: string[] }
    app.delete("/workspaces/:id/files", authMiddleware, (req, res) => {
        const wsId = req.params.id as string;
        const ws = workspaceStore.get(wsId);
        if (!ws) {
            res.status(404).json({ error: `Workspace not found: ${wsId}` });
            return;
        }

        const { paths } = req.body as { paths?: string[] };
        if (!Array.isArray(paths) || paths.length === 0) {
            res.status(400).json({ error: "paths array is required and must be non-empty" });
            return;
        }

        const errors: string[] = [];
        for (const p of paths) {
            try {
                workspaceStore.deleteFile(wsId, p);
            } catch (e: any) {
                errors.push(`${p}: ${e.message}`);
            }
        }

        if (errors.length > 0) {
            res.status(207).json({ ok: false, errors });
        } else {
            res.json({ ok: true, deleted: paths.length });
        }
    });

    // POST /workspaces/:id/sync/complete — finalize sync session
    // Optionally triggers a re-index of the workspace.
    app.post("/workspaces/:id/sync/complete", authMiddleware, async (req, res) => {
        const wsId = req.params.id as string;
        const ws = workspaceStore.get(wsId);
        if (!ws) {
            res.status(404).json({ error: `Workspace not found: ${wsId}` });
            return;
        }

        const { triggerIndex } = req.body as { triggerIndex?: boolean };

        if (triggerIndex) {
            // Delegate to the start_index handler via the same code path
            const result = await handlers.handleStartIndex({ workspaceId: wsId, force: true });
            res.json({ ok: true, indexStarted: true, result });
        } else {
            res.json({ ok: true, indexStarted: false, message: "Sync complete. Call start_index to (re-)index." });
        }
    });

    // ── Auth verification endpoint (used by admin dashboard login) ──
    app.post("/api/auth/verify", (req, res) => {
        const token = configStore.get("authToken") || cfg.authToken;
        if (!token) {
            // No auth configured — allow access
            res.json({ ok: true, message: "No authentication required" });
            return;
        }
        const { token: inputToken } = req.body as { token?: string };
        if (inputToken && inputToken === token) {
            res.json({ ok: true });
        } else {
            res.status(401).json({ ok: false, error: "Invalid token" });
        }
    });

    // ── Static files for admin dashboard ──────────────────────
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const adminDistPath = path.resolve(__dirname, "../../admin-ui/dist");
    app.use("/admin", express.static(adminDistPath));
    // SPA fallback — serve index.html for any unmatched /admin/* route
    app.get("/admin/*", (_req, res) => {
        res.sendFile(path.join(adminDistPath, "index.html"));
    });

    // ── Start listening ────────────────────────────────────────
    app.listen(cfg.port, () => {
        console.log(`[ACE] Server listening on http://0.0.0.0:${cfg.port}`);
        console.log(`[ACE] MCP endpoint:      POST http://0.0.0.0:${cfg.port}/mcp`);
        console.log(`[ACE] Health check:      GET  http://0.0.0.0:${cfg.port}/health`);
        console.log(`[ACE] Admin dashboard:   http://0.0.0.0:${cfg.port}/admin`);
        console.log(`[ACE] Admin API:         http://0.0.0.0:${cfg.port}/api/admin`);
        console.log(`[ACE] Workspace API:     POST http://0.0.0.0:${cfg.port}/workspaces`);
    });
}

// ── Graceful shutdown ──────────────────────────────────────────
process.on("SIGINT", () => {
    console.log("[ACE] SIGINT received, shutting down...");
    process.exit(0);
});
process.on("SIGTERM", () => {
    console.log("[ACE] SIGTERM received, shutting down...");
    process.exit(0);
});

main().catch((err) => {
    console.error("[ACE] Fatal error:", err);
    process.exit(1);
});
