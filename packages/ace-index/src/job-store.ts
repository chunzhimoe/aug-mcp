/**
 * Job Store — tracks indexing jobs by repoId.
 *
 * Persisted as JSON on the persistent volume.
 * Replaces the old SnapshotManager which used ~/.context/.
 */
import * as fs from "fs";
import * as path from "path";

export type JobStatus = 'queued' | 'indexing' | 'completed' | 'limit_reached' | 'failed';

export interface IndexJob {
    repoId: string;
    status: JobStatus;
    progress: number;          // 0-100
    indexedFiles?: number;
    totalChunks?: number;
    errorMessage?: string;
    startedAt: string;
    updatedAt: string;
}

export class JobStore {
    private storePath: string;
    private jobs: Map<string, IndexJob> = new Map();

    constructor(dataDir: string) {
        this.storePath = path.join(dataDir, 'job-store.json');
    }

    // ── Persistence ────────────────────────────────────────

    load(): void {
        try {
            if (!fs.existsSync(this.storePath)) return;
            const data = JSON.parse(fs.readFileSync(this.storePath, 'utf8'));
            if (data.jobs && typeof data.jobs === 'object') {
                for (const [id, job] of Object.entries(data.jobs)) {
                    const j = job as IndexJob;
                    // Mark any "indexing"/"queued" jobs as failed (server restarted)
                    if (j.status === 'indexing' || j.status === 'queued') {
                        j.status = 'failed';
                        j.errorMessage = 'Server restarted during indexing';
                        j.updatedAt = new Date().toISOString();
                    }
                    this.jobs.set(id, j);
                }
            }
            console.log(`[JOBS] Loaded ${this.jobs.size} jobs`);
        } catch (err: any) {
            console.error(`[JOBS] Failed to load job store: ${err.message}`);
        }
    }

    private save(): void {
        try {
            const dir = path.dirname(this.storePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            const obj: Record<string, IndexJob> = {};
            for (const [id, job] of this.jobs) {
                obj[id] = job;
            }
            fs.writeFileSync(this.storePath, JSON.stringify({ jobs: obj, lastUpdated: new Date().toISOString() }, null, 2));
        } catch (err: any) {
            console.error(`[JOBS] Failed to save job store: ${err.message}`);
        }
    }

    // ── CRUD ───────────────────────────────────────────────

    get(repoId: string): IndexJob | undefined {
        return this.jobs.get(repoId);
    }

    /**
     * Create or reset a job for a repo.
     */
    create(repoId: string): IndexJob {
        const now = new Date().toISOString();
        const job: IndexJob = {
            repoId,
            status: 'queued',
            progress: 0,
            startedAt: now,
            updatedAt: now,
        };
        this.jobs.set(repoId, job);
        this.save();
        return job;
    }

    setIndexing(repoId: string, progress: number): void {
        const job = this.jobs.get(repoId);
        if (!job) return;
        job.status = 'indexing';
        job.progress = progress;
        job.updatedAt = new Date().toISOString();
        // Throttle saves — only save every 2 seconds
        this.save();
    }

    setCompleted(repoId: string, indexedFiles: number, totalChunks: number, limitReached = false): void {
        const job = this.jobs.get(repoId);
        if (!job) return;
        job.status = limitReached ? 'limit_reached' : 'completed';
        job.progress = 100;
        job.indexedFiles = indexedFiles;
        job.totalChunks = totalChunks;
        job.updatedAt = new Date().toISOString();
        this.save();
    }

    setFailed(repoId: string, errorMessage: string): void {
        const job = this.jobs.get(repoId);
        if (!job) return;
        job.status = 'failed';
        job.errorMessage = errorMessage;
        job.updatedAt = new Date().toISOString();
        this.save();
    }

    remove(repoId: string): void {
        this.jobs.delete(repoId);
        this.save();
    }
}
