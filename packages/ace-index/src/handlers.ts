/**
 * MCP tool handlers for ace-index.
 *
 * Tools operate on repoId OR workspaceId (not absolute paths). The server owns
 * the repos — it clones them from Git and indexes from the server-side checkout.
 * Workspaces receive files via the sync HTTP API.
 *
 * Tools:
 *   register_repo       — register a Git URL, clone/pull, return repoId
 *   register_workspace  — register a local workspace, return workspaceId
 *   start_index         — start (or re-start) indexing for a repoId or workspaceId
 *   search_code         — semantic search within a repoId or workspaceId
 *   get_index_status    — check indexing progress
 *   clear_index         — drop the index for a repoId or workspaceId
 */
import { Context, FileSynchronizer } from "@zilliz/claude-context-core";
import { COLLECTION_LIMIT_MESSAGE } from "@zilliz/claude-context-core";
import { RepoRegistry } from "./repo-registry.js";
import { JobStore } from "./job-store.js";
import { WorkspaceStore } from "./workspace-store.js";

// ── Mutex ────────────────────────────────────────────────────
// Per-sourceId lock to prevent concurrent indexing of the same source.
const indexingLocks = new Map<string, boolean>();

function acquireLock(sourceId: string): boolean {
    if (indexingLocks.get(sourceId)) return false;
    indexingLocks.set(sourceId, true);
    return true;
}

function releaseLock(sourceId: string): void {
    indexingLocks.delete(sourceId);
}

// ── Response helpers ─────────────────────────────────────────

function ok(text: string) {
    return { content: [{ type: "text" as const, text }] };
}

function err(text: string) {
    return { content: [{ type: "text" as const, text: `Error: ${text}` }], isError: true as const };
}

// ── ToolHandlers ─────────────────────────────────────────────

export class ToolHandlers {
    private context: Context;
    private registry: RepoRegistry;
    private jobStore: JobStore;
    private workspaceStore: WorkspaceStore;

    constructor(
        context: Context,
        registry: RepoRegistry,
        jobStore: JobStore,
        workspaceStore: WorkspaceStore,
    ) {
        this.context = context;
        this.registry = registry;
        this.jobStore = jobStore;
        this.workspaceStore = workspaceStore;
    }

    // ── register_repo ──────────────────────────────────────────

    async handleRegisterRepo(args: Record<string, unknown>) {
        const gitUrl = args.gitUrl as string;
        const branch = (args.branch as string) || undefined; // undefined → auto-detect

        if (!gitUrl) {
            return err('gitUrl is required');
        }

        try {
            const entry = this.registry.register(gitUrl, branch);
            console.log(`[HANDLER] Cloning/pulling ${entry.repoId}...`);
            const localPath = await this.registry.cloneOrPull(entry.repoId);

            return ok(
                `Repository registered and cloned.\n` +
                `  repoId: ${entry.repoId}\n` +
                `  gitUrl: ${gitUrl}\n` +
                `  branch: ${entry.branch}\n` +
                `  localPath: ${localPath}\n` +
                `\nUse start_index with repoId="${entry.repoId}" to index this repository.`
            );
        } catch (e: any) {
            return err(`Failed to register repo: ${e.message}`);
        }
    }

    // ── register_workspace ─────────────────────────────────────

    async handleRegisterWorkspace(args: Record<string, unknown>) {
        const name = args.name as string;
        const description = (args.description as string) || '';

        if (!name) {
            return err('name is required');
        }

        try {
            const ws = this.workspaceStore.register(name, description);
            return ok(
                `Workspace registered.\n` +
                `  workspaceId: ${ws.workspaceId}\n` +
                `  name: ${ws.name}\n` +
                `\nUpload files via PUT /workspaces/${ws.workspaceId}/files, ` +
                `then call start_index with workspaceId="${ws.workspaceId}".`
            );
        } catch (e: any) {
            return err(`Failed to register workspace: ${e.message}`);
        }
    }

    // ── start_index ────────────────────────────────────────────

    async handleStartIndex(args: Record<string, unknown>) {
        const repoId = args.repoId as string | undefined;
        const workspaceId = args.workspaceId as string | undefined;
        const force = (args.force as boolean) || false;

        if (!repoId && !workspaceId) {
            return err('Either repoId or workspaceId is required');
        }

        // ── Repo mode ──────────────────────────────────────────
        if (repoId) {
            const entry = this.registry.get(repoId);
            if (!entry) {
                return err(`Repository not found: ${repoId}. Use register_repo first.`);
            }

            const existingJob = this.jobStore.get(repoId);

            if (existingJob && existingJob.status === 'indexing' && !force) {
                return err(
                    `Repository ${repoId} is already being indexed ` +
                    `(${existingJob.progress.toFixed(1)}%). Use force=true to restart.`
                );
            }

            if (existingJob && existingJob.status === 'completed' && !force) {
                return ok(
                    `Repository ${repoId} is already indexed ` +
                    `(${existingJob.indexedFiles} files, ${existingJob.totalChunks} chunks). ` +
                    `Use force=true to re-index.`
                );
            }

            // Check collection limit BEFORE starting
            const canCreate = await this.context.getVectorDatabase().checkCollectionLimit();
            if (!canCreate) {
                return err(COLLECTION_LIMIT_MESSAGE);
            }

            // Pull latest — hard fail if it goes wrong
            try {
                await this.registry.cloneOrPull(repoId);
            } catch (e: any) {
                return err(`Git pull failed for ${repoId}: ${e.message}. Fix the repo or re-register and retry.`);
            }

            const localPath = this.registry.getLocalPath(repoId);
            if (!localPath) {
                return err(`Repository checkout not found for ${repoId}. Re-register the repo.`);
            }

            // Acquire mutex
            if (!acquireLock(repoId)) {
                return err(`Repository ${repoId} is already being indexed (lock held). Use get_index_status to check progress.`);
            }

            // Clear existing index if forcing
            if (force && await this.context.hasIndex(localPath)) {
                console.log(`[HANDLER] Force re-index: clearing existing index for ${repoId}`);
                await this.context.clearIndex(localPath);
            }

            this.jobStore.create(repoId);
            this.startBackgroundIndexing(repoId, localPath);

            return ok(
                `Started indexing for repository ${repoId}.\n` +
                `  localPath: ${localPath}\n` +
                `\nIndexing runs in the background. Use get_index_status with repoId="${repoId}" to check progress.`
            );
        }

        // ── Workspace mode ─────────────────────────────────────
        const ws = this.workspaceStore.get(workspaceId!);
        if (!ws) {
            return err(`Workspace not found: ${workspaceId}. Use register_workspace first.`);
        }

        const existingJob = this.jobStore.get(workspaceId!);

        if (existingJob && existingJob.status === 'indexing' && !force) {
            return err(
                `Workspace ${workspaceId} is already being indexed ` +
                `(${existingJob.progress.toFixed(1)}%). Use force=true to restart.`
            );
        }

        if (existingJob && existingJob.status === 'completed' && !force) {
            return ok(
                `Workspace ${workspaceId} is already indexed ` +
                `(${existingJob.indexedFiles} files, ${existingJob.totalChunks} chunks). ` +
                `Use force=true to re-index.`
            );
        }

        const canCreate = await this.context.getVectorDatabase().checkCollectionLimit();
        if (!canCreate) {
            return err(COLLECTION_LIMIT_MESSAGE);
        }

        const localPath = ws.localPath;

        if (!acquireLock(workspaceId!)) {
            return err(`Workspace ${workspaceId} is already being indexed. Use get_index_status to check progress.`);
        }

        if (force && await this.context.hasIndex(localPath)) {
            await this.context.clearIndex(localPath);
        }

        this.jobStore.create(workspaceId!);
        this.startBackgroundIndexing(workspaceId!, localPath);

        return ok(
            `Started indexing for workspace ${workspaceId}.\n` +
            `\nIndexing runs in the background. Use get_index_status with workspaceId="${workspaceId}" to check progress.`
        );
    }

    private async startBackgroundIndexing(sourceId: string, localPath: string): Promise<void> {
        try {
            console.log(`[INDEX] Starting background indexing for ${sourceId} at ${localPath}`);
            this.jobStore.setIndexing(sourceId, 0);

            const stats = await this.context.indexCodebase(localPath, (progress) => {
                this.jobStore.setIndexing(sourceId, progress.percentage);
                console.log(`[INDEX] ${sourceId}: ${progress.phase} — ${progress.percentage.toFixed(1)}%`);
            });

            const limitReached = stats.status === 'limit_reached';
            this.jobStore.setCompleted(sourceId, stats.indexedFiles, stats.totalChunks, limitReached);

            if (limitReached) {
                console.warn(`[INDEX] ${sourceId}: collection limit reached after ${stats.indexedFiles} files`);
            } else {
                console.log(`[INDEX] Completed ${sourceId}: ${stats.indexedFiles} files, ${stats.totalChunks} chunks`);
            }
        } catch (e: any) {
            const msg = e.message || String(e);
            console.error(`[INDEX] Failed ${sourceId}: ${msg}`);
            this.jobStore.setFailed(sourceId, msg);
        } finally {
            releaseLock(sourceId);
        }
    }

    // ── search_code ────────────────────────────────────────────

    async handleSearchCode(args: Record<string, unknown>) {
        const repoId = args.repoId as string | undefined;
        const workspaceId = args.workspaceId as string | undefined;
        const query = args.query as string;
        const limit = Math.min((args.limit as number) || 10, 50);

        if (!repoId && !workspaceId) return err('Either repoId or workspaceId is required');
        if (!query) return err('query is required');

        const sourceId = repoId || workspaceId!;

        let localPath: string | undefined;
        if (repoId) {
            const entry = this.registry.get(repoId);
            if (!entry) return err(`Repository not found: ${repoId}. Use register_repo first.`);
            localPath = this.registry.getLocalPath(repoId);
            if (!localPath) return err(`Repository not cloned: ${repoId}.`);
        } else {
            const ws = this.workspaceStore.get(workspaceId!);
            if (!ws) return err(`Workspace not found: ${workspaceId}. Use register_workspace first.`);
            localPath = ws.localPath;
        }

        const job = this.jobStore.get(sourceId);
        const hasIndex = await this.context.hasIndex(localPath);

        if (!hasIndex && (!job || job.status !== 'indexing')) {
            return err(
                `Source ${sourceId} is not indexed. ` +
                `Use start_index first.`
            );
        }

        let statusNote = '';
        if (job && job.status === 'indexing') {
            statusNote = `\n(Indexing in progress: ${job.progress.toFixed(1)}% — results may be incomplete)`;
        } else if (job && job.status === 'limit_reached') {
            statusNote = `\n(Warning: index is partial — collection limit was reached during indexing)`;
        }

        let filterExpr: string | undefined;
        if (Array.isArray(args.extensionFilter) && (args.extensionFilter as string[]).length > 0) {
            const exts = (args.extensionFilter as string[])
                .filter(v => typeof v === 'string' && v.trim().length > 0)
                .map(v => v.trim());
            if (exts.length > 0) {
                const quoted = exts.map(e => `'${e}'`).join(', ');
                filterExpr = `fileExtension in [${quoted}]`;
            }
        }

        try {
            const results = await this.context.semanticSearch(
                localPath,
                query,
                limit,
                0.3,
                filterExpr,
            );

            if (results.length === 0) {
                return ok(`No results found for "${query}" in ${sourceId}.${statusNote}`);
            }

            const formatted = results.map((r: any, i: number) => {
                const loc = `${r.relativePath}:${r.startLine}-${r.endLine}`;
                const content = r.content.length > 5000
                    ? r.content.substring(0, 5000) + '...'
                    : r.content;
                return (
                    `${i + 1}. [${r.language}] ${loc}\n` +
                    `\`\`\`${r.language}\n${content}\n\`\`\``
                );
            }).join('\n\n');

            return ok(`Found ${results.length} results for "${query}" in ${sourceId}${statusNote}\n\n${formatted}`);
        } catch (e: any) {
            return err(`Search failed: ${e.message}`);
        }
    }

    // ── get_index_status ───────────────────────────────────────

    async handleGetIndexStatus(args: Record<string, unknown>) {
        const repoId = args.repoId as string | undefined;
        const workspaceId = args.workspaceId as string | undefined;

        if (!repoId && !workspaceId) return err('Either repoId or workspaceId is required');

        const sourceId = repoId || workspaceId!;

        if (repoId && !this.registry.get(repoId)) {
            return err(`Repository not found: ${repoId}.`);
        }
        if (workspaceId && !this.workspaceStore.get(workspaceId)) {
            return err(`Workspace not found: ${workspaceId}.`);
        }

        const job = this.jobStore.get(sourceId);
        if (!job) {
            return ok(`Source ${sourceId} has not been indexed yet.`);
        }

        switch (job.status) {
            case 'queued':
                return ok(`${sourceId}: queued for indexing.`);
            case 'indexing':
                return ok(`${sourceId}: indexing in progress (${job.progress.toFixed(1)}%).`);
            case 'completed':
                return ok(
                    `${sourceId}: fully indexed.\n` +
                    `  Files: ${job.indexedFiles}\n` +
                    `  Chunks: ${job.totalChunks}\n` +
                    `  Updated: ${job.updatedAt}`
                );
            case 'limit_reached':
                return ok(
                    `${sourceId}: partially indexed (collection limit reached).\n` +
                    `  Files indexed so far: ${job.indexedFiles}\n` +
                    `  Chunks: ${job.totalChunks}\n` +
                    `  Note: ${COLLECTION_LIMIT_MESSAGE}`
                );
            case 'failed':
                return ok(
                    `${sourceId}: indexing failed.\n` +
                    `  Error: ${job.errorMessage}\n` +
                    `  You can retry with start_index.`
                );
            default:
                return ok(`${sourceId}: unknown status.`);
        }
    }

    // ── clear_index ────────────────────────────────────────────

    async handleClearIndex(args: Record<string, unknown>) {
        const repoId = args.repoId as string | undefined;
        const workspaceId = args.workspaceId as string | undefined;

        if (!repoId && !workspaceId) return err('Either repoId or workspaceId is required');

        const sourceId = repoId || workspaceId!;

        let localPath: string | undefined;
        if (repoId) {
            const entry = this.registry.get(repoId);
            if (!entry) return err(`Repository not found: ${repoId}.`);
            localPath = this.registry.getLocalPath(repoId);
        } else {
            const ws = this.workspaceStore.get(workspaceId!);
            if (!ws) return err(`Workspace not found: ${workspaceId}.`);
            localPath = ws.localPath;
        }

        try {
            if (localPath && await this.context.hasIndex(localPath)) {
                await this.context.clearIndex(localPath);
                console.log(`[HANDLER] Cleared index for ${sourceId}`);
            }
            this.jobStore.remove(sourceId);
            return ok(`Index cleared for ${sourceId}.`);
        } catch (e: any) {
            return err(`Failed to clear index: ${e.message}`);
        }
    }
}
