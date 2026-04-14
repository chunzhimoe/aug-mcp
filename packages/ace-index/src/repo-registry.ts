/**
 * Repo Registry — manages registered repositories.
 *
 * Each repo has:
 *   - repoId: deterministic slug (e.g. "github-com-user-repo")
 *   - gitUrl: the clone URL
 *   - branch: default branch to track
 *   - localPath: where we clone it under dataDir
 *   - status: 'registered' | 'cloning' | 'cloned' | 'error'
 *
 * State is persisted as JSON on the persistent volume.
 */
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

export interface RepoEntry {
    repoId: string;
    gitUrl: string;
    branch: string;
    localPath: string;
    status: 'registered' | 'cloning' | 'cloned' | 'error';
    errorMessage?: string;
    lastUpdated: string;
}

export class RepoRegistry {
    private registryPath: string;
    private reposDir: string;
    private repos: Map<string, RepoEntry> = new Map();

    constructor(dataDir: string) {
        this.registryPath = path.join(dataDir, 'repo-registry.json');
        this.reposDir = path.join(dataDir, 'repos');
    }

    // ── Helpers ────────────────────────────────────────────

    /**
     * Derive a deterministic repoId from a git URL.
     * e.g. "https://github.com/user/repo.git" → "github-com-user-repo"
     */
    static deriveRepoId(gitUrl: string): string {
        // Strip protocol, .git suffix, trailing slashes
        let cleaned = gitUrl
            .replace(/^(https?:\/\/|git@|ssh:\/\/)/, '')
            .replace(/\.git$/, '')
            .replace(/\/+$/, '')
            .replace(/:/g, '/');  // git@github.com:user/repo → github.com/user/repo
        // Replace non-alphanumeric with dashes, collapse multiples
        return cleaned
            .replace(/[^a-zA-Z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
            .toLowerCase();
    }

    // ── Persistence ────────────────────────────────────────

    load(): void {
        try {
            if (!fs.existsSync(this.registryPath)) {
                console.log('[REPO] No existing registry, starting fresh');
                return;
            }
            const data = JSON.parse(fs.readFileSync(this.registryPath, 'utf8'));
            if (Array.isArray(data.repos)) {
                for (const entry of data.repos) {
                    this.repos.set(entry.repoId, entry);
                }
            }
            console.log(`[REPO] Loaded ${this.repos.size} repos from registry`);
        } catch (err: any) {
            console.error(`[REPO] Failed to load registry: ${err.message}`);
        }
    }

    private save(): void {
        try {
            const dir = path.dirname(this.registryPath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            const data = { repos: Array.from(this.repos.values()), lastUpdated: new Date().toISOString() };
            fs.writeFileSync(this.registryPath, JSON.stringify(data, null, 2));
        } catch (err: any) {
            console.error(`[REPO] Failed to save registry: ${err.message}`);
        }
    }

    // ── CRUD ───────────────────────────────────────────────

    get(repoId: string): RepoEntry | undefined {
        return this.repos.get(repoId);
    }

    list(): RepoEntry[] {
        return Array.from(this.repos.values());
    }

    /**
     * Register a repo. If already registered with same URL, return existing.
     * If registered with different URL, update.
     */
    register(gitUrl: string, branch: string = 'main'): RepoEntry {
        const repoId = RepoRegistry.deriveRepoId(gitUrl);
        const existing = this.repos.get(repoId);

        if (existing && existing.gitUrl === gitUrl && existing.branch === branch) {
            console.log(`[REPO] Repo already registered: ${repoId}`);
            return existing;
        }

        const entry: RepoEntry = {
            repoId,
            gitUrl,
            branch,
            localPath: path.join(this.reposDir, repoId),
            status: 'registered',
            lastUpdated: new Date().toISOString(),
        };

        this.repos.set(repoId, entry);
        this.save();
        console.log(`[REPO] Registered repo: ${repoId} → ${gitUrl} (branch: ${branch})`);
        return entry;
    }

    /**
     * Update entry status and persist.
     */
    updateStatus(repoId: string, status: RepoEntry['status'], errorMessage?: string): void {
        const entry = this.repos.get(repoId);
        if (!entry) return;
        entry.status = status;
        entry.errorMessage = errorMessage;
        entry.lastUpdated = new Date().toISOString();
        this.save();
    }

    // ── Git operations ─────────────────────────────────────

    /**
     * Detect the remote default branch for a git URL using ls-remote.
     * Falls back to 'main' if detection fails.
     */
    static async detectDefaultBranch(gitUrl: string): Promise<string> {
        try {
            const { stdout } = await execFileAsync('git', ['ls-remote', '--symref', gitUrl, 'HEAD'], {
                timeout: 15000,
            });
            // Output looks like: "ref: refs/heads/main\tHEAD"
            const match = stdout.match(/^ref: refs\/heads\/(\S+)\s+HEAD/m);
            if (match) {
                return match[1];
            }
        } catch {
            // fall through
        }
        return 'main';
    }

    /**
     * Clone or pull a repo. Updates status as it goes.
     */
    async cloneOrPull(repoId: string): Promise<string> {
        const entry = this.repos.get(repoId);
        if (!entry) throw new Error(`Repo not found: ${repoId}`);

        const localPath = entry.localPath;

        try {
            if (fs.existsSync(path.join(localPath, '.git'))) {
                // Already cloned — pull latest
                console.log(`[REPO] Pulling latest for ${repoId}...`);
                this.updateStatus(repoId, 'cloning');
                await execFileAsync('git', ['fetch', 'origin', entry.branch], { cwd: localPath });
                await execFileAsync('git', ['reset', '--hard', `origin/${entry.branch}`], { cwd: localPath });
                this.updateStatus(repoId, 'cloned');
                console.log(`[REPO] Pull complete for ${repoId}`);
            } else {
                // Fresh clone — resolve branch first
                let branch = entry.branch;
                if (!branch || branch === 'main') {
                    // Try to detect real default branch; if detection succeeds use it
                    const detected = await RepoRegistry.detectDefaultBranch(entry.gitUrl);
                    if (detected !== branch) {
                        console.log(`[REPO] Detected default branch "${detected}" for ${repoId} (was "${branch}")`);
                        branch = detected;
                        entry.branch = branch;
                        this.save();
                    }
                }

                console.log(`[REPO] Cloning ${repoId} from ${entry.gitUrl} (branch: ${branch})...`);
                this.updateStatus(repoId, 'cloning');

                // Ensure parent dir exists
                if (!fs.existsSync(this.reposDir)) {
                    fs.mkdirSync(this.reposDir, { recursive: true });
                }

                await execFileAsync('git', [
                    'clone',
                    '--depth', '1',
                    '--single-branch',
                    '--branch', branch,
                    entry.gitUrl,
                    localPath,
                ]);

                this.updateStatus(repoId, 'cloned');
                console.log(`[REPO] Clone complete for ${repoId}`);
            }

            return localPath;
        } catch (err: any) {
            const msg = err.stderr || err.message || String(err);
            console.error(`[REPO] Git operation failed for ${repoId}: ${msg}`);
            this.updateStatus(repoId, 'error', msg);
            throw new Error(`Git operation failed: ${msg}`);
        }
    }

    /**
     * Get the local filesystem path for a repo. Returns undefined if not cloned.
     */
    getLocalPath(repoId: string): string | undefined {
        const entry = this.repos.get(repoId);
        if (!entry || entry.status !== 'cloned') return undefined;
        if (!fs.existsSync(entry.localPath)) return undefined;
        return entry.localPath;
    }

    /**
     * Remove a repo entirely (registry entry + cloned files).
     */
    async remove(repoId: string): Promise<void> {
        const entry = this.repos.get(repoId);
        if (!entry) return;

        // Remove cloned files
        if (fs.existsSync(entry.localPath)) {
            fs.rmSync(entry.localPath, { recursive: true, force: true });
            console.log(`[REPO] Removed cloned files: ${entry.localPath}`);
        }

        this.repos.delete(repoId);
        this.save();
        console.log(`[REPO] Removed repo from registry: ${repoId}`);
    }
}
