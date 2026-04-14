/**
 * Workspace Store — manages local workspace registrations.
 *
 * A "workspace" is a directory on the server populated via the sync HTTP API
 * (PUT /workspaces/:id/files). This allows clients to push uncommitted local
 * changes so they get indexed alongside Git-cloned repos.
 *
 * State is persisted as JSON on the persistent volume.
 */
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";

export interface WorkspaceEntry {
    workspaceId: string;
    name: string;
    description: string;
    localPath: string;
    createdAt: string;
    updatedAt: string;
}

export class WorkspaceStore {
    private storePath: string;
    private workspacesDir: string;
    private workspaces: Map<string, WorkspaceEntry> = new Map();

    constructor(dataDir: string) {
        this.storePath = path.join(dataDir, 'workspace-store.json');
        this.workspacesDir = path.join(dataDir, 'workspaces');
    }

    // ── Persistence ────────────────────────────────────────────

    load(): void {
        try {
            if (!fs.existsSync(this.storePath)) {
                console.log('[WS] No existing workspace store, starting fresh');
                return;
            }
            const data = JSON.parse(fs.readFileSync(this.storePath, 'utf8'));
            if (Array.isArray(data.workspaces)) {
                for (const ws of data.workspaces) {
                    this.workspaces.set(ws.workspaceId, ws);
                }
            }
            console.log(`[WS] Loaded ${this.workspaces.size} workspaces`);
        } catch (e: any) {
            console.error(`[WS] Failed to load workspace store: ${e.message}`);
        }
    }

    private save(): void {
        try {
            const dir = path.dirname(this.storePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            const data = {
                workspaces: Array.from(this.workspaces.values()),
                lastUpdated: new Date().toISOString(),
            };
            fs.writeFileSync(this.storePath, JSON.stringify(data, null, 2));
        } catch (e: any) {
            console.error(`[WS] Failed to save workspace store: ${e.message}`);
        }
    }

    // ── CRUD ───────────────────────────────────────────────────

    get(workspaceId: string): WorkspaceEntry | undefined {
        return this.workspaces.get(workspaceId);
    }

    list(): WorkspaceEntry[] {
        return Array.from(this.workspaces.values());
    }

    /**
     * Register a workspace. A stable workspaceId is derived from the name.
     */
    register(name: string, description = ''): WorkspaceEntry {
        const workspaceId = crypto
            .createHash('md5')
            .update(name)
            .digest('hex')
            .slice(0, 16);

        const existing = this.workspaces.get(workspaceId);
        if (existing) {
            console.log(`[WS] Workspace already registered: ${workspaceId}`);
            return existing;
        }

        const localPath = path.join(this.workspacesDir, workspaceId);
        fs.mkdirSync(localPath, { recursive: true });

        const now = new Date().toISOString();
        const ws: WorkspaceEntry = {
            workspaceId,
            name,
            description,
            localPath,
            createdAt: now,
            updatedAt: now,
        };

        this.workspaces.set(workspaceId, ws);
        this.save();
        console.log(`[WS] Registered workspace: ${workspaceId} (${name})`);
        return ws;
    }

    remove(workspaceId: string): void {
        const ws = this.workspaces.get(workspaceId);
        if (!ws) return;

        if (fs.existsSync(ws.localPath)) {
            fs.rmSync(ws.localPath, { recursive: true, force: true });
        }

        this.workspaces.delete(workspaceId);
        this.save();
        console.log(`[WS] Removed workspace: ${workspaceId}`);
    }

    /**
     * Write a file into the workspace directory.
     */
    upsertFile(workspaceId: string, relativePath: string, content: string): void {
        const ws = this.workspaces.get(workspaceId);
        if (!ws) throw new Error(`Workspace not found: ${workspaceId}`);

        // Security: prevent path traversal
        const safePath = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, '');
        const fullPath = path.join(ws.localPath, safePath);

        // Ensure parent dir exists
        fs.mkdirSync(path.dirname(fullPath), { recursive: true });
        fs.writeFileSync(fullPath, content, 'utf8');

        ws.updatedAt = new Date().toISOString();
        this.save();
    }

    /**
     * Remove a file from the workspace directory.
     */
    deleteFile(workspaceId: string, relativePath: string): void {
        const ws = this.workspaces.get(workspaceId);
        if (!ws) throw new Error(`Workspace not found: ${workspaceId}`);

        const safePath = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, '');
        const fullPath = path.join(ws.localPath, safePath);

        if (fs.existsSync(fullPath)) {
            fs.unlinkSync(fullPath);
        }

        ws.updatedAt = new Date().toISOString();
        this.save();
    }
}
