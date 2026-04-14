/**
 * Config Store — persistent configuration layer on top of environment variables.
 *
 * Priority: env vars > persisted config > defaults
 *
 * Stored at ${ACE_DATA_DIR}/config.json. Sensitive fields (API keys / tokens)
 * are stored in plain text on the volume but are returned masked via the API.
 */
import * as fs from "fs";
import * as path from "path";

// Fields that should be masked in API responses
const SENSITIVE_FIELDS = new Set([
    "openaiApiKey",
    "voyageaiApiKey",
    "geminiApiKey",
    "milvusToken",
    "authToken",
    "voyageaiRerankerApiKey",
]);

export interface PersistentConfig {
    port?: number;
    authToken?: string;
    embeddingProvider?: string;
    embeddingModel?: string;
    openaiApiKey?: string;
    openaiBaseUrl?: string;
    voyageaiApiKey?: string;
    geminiApiKey?: string;
    geminiBaseUrl?: string;
    ollamaModel?: string;
    ollamaHost?: string;
    milvusAddress?: string;
    milvusToken?: string;
    voyageaiRerankerApiKey?: string;
}

export class ConfigStore {
    private storePath: string;
    private config: PersistentConfig = {};

    constructor(dataDir: string) {
        this.storePath = path.join(dataDir, "config.json");
    }

    // ── Persistence ────────────────────────────────────────────

    load(): void {
        try {
            if (!fs.existsSync(this.storePath)) {
                console.log("[CONFIG] No persisted config found, using env vars only");
                return;
            }
            this.config = JSON.parse(fs.readFileSync(this.storePath, "utf8"));
            console.log(`[CONFIG] Loaded persisted config from ${this.storePath}`);
        } catch (e: any) {
            console.error(`[CONFIG] Failed to load config: ${e.message}`);
        }
    }

    private save(): void {
        try {
            const dir = path.dirname(this.storePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            fs.writeFileSync(this.storePath, JSON.stringify(this.config, null, 2));
            console.log("[CONFIG] Config saved");
        } catch (e: any) {
            console.error(`[CONFIG] Failed to save config: ${e.message}`);
        }
    }

    // ── Read ───────────────────────────────────────────────────

    /**
     * Get effective value for a config key.
     * Priority: env var > persisted > fallback
     */
    get<K extends keyof PersistentConfig>(key: K, fallback?: PersistentConfig[K]): PersistentConfig[K] | undefined {
        // Map config key to env var name
        const envName = this.keyToEnv(key);
        const envVal = envName ? process.env[envName] : undefined;
        if (envVal !== undefined && envVal !== "") {
            return envVal as any;
        }
        if (this.config[key] !== undefined) {
            return this.config[key];
        }
        return fallback;
    }

    /**
     * Return the full effective config (env + persisted + defaults), with
     * sensitive fields masked for safe API responses.
     */
    getMasked(): Record<string, unknown> {
        const effective = this.getEffective();
        const masked: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(effective)) {
            if (SENSITIVE_FIELDS.has(k) && typeof v === "string" && v.length > 0) {
                masked[k] = v.length > 8 ? v.slice(0, 4) + "****" + v.slice(-4) : "****";
            } else {
                masked[k] = v;
            }
        }
        return masked;
    }

    /**
     * Return the full effective config (env + persisted + defaults), unmasked.
     * Used internally only.
     */
    getEffective(): PersistentConfig {
        const defaults = this.getDefaults();
        const result: PersistentConfig = {};

        for (const key of Object.keys(defaults) as (keyof PersistentConfig)[]) {
            (result as any)[key] = this.get(key, (defaults as any)[key]);
        }
        return result;
    }

    // ── Write ──────────────────────────────────────────────────

    /**
     * Update one or more config keys. Only non-undefined values are persisted.
     * Returns the list of changed keys.
     */
    update(partial: Partial<PersistentConfig>): string[] {
        const changed: string[] = [];
        for (const [k, v] of Object.entries(partial)) {
            if (v === undefined || v === null) continue;
            if ((this.config as any)[k] !== v) {
                (this.config as any)[k] = v;
                changed.push(k);
            }
        }
        if (changed.length > 0) {
            this.save();
        }
        return changed;
    }

    // ── Helpers ────────────────────────────────────────────────

    private keyToEnv(key: keyof PersistentConfig): string | undefined {
        const map: Record<string, string> = {
            port: "PORT",
            authToken: "ACE_AUTH_TOKEN",
            embeddingProvider: "EMBEDDING_PROVIDER",
            embeddingModel: "EMBEDDING_MODEL",
            openaiApiKey: "OPENAI_API_KEY",
            openaiBaseUrl: "OPENAI_BASE_URL",
            voyageaiApiKey: "VOYAGEAI_API_KEY",
            geminiApiKey: "GEMINI_API_KEY",
            geminiBaseUrl: "GEMINI_BASE_URL",
            ollamaModel: "OLLAMA_MODEL",
            ollamaHost: "OLLAMA_HOST",
            milvusAddress: "MILVUS_ADDRESS",
            milvusToken: "MILVUS_TOKEN",
            voyageaiRerankerApiKey: "VOYAGEAI_RERANKER_API_KEY",
        };
        return map[key];
    }

    private getDefaults(): PersistentConfig {
        return {
            port: 3000,
            embeddingProvider: "VoyageAI",
            embeddingModel: undefined, // resolved per provider
            ollamaHost: "http://127.0.0.1:11434",
        };
    }
}
