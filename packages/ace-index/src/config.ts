/**
 * ace-index server configuration.
 * All config comes from environment variables — no ~/.context, no local file reads.
 */

export interface AceIndexConfig {
    /** HTTP server port */
    port: number;

    /** Optional bearer token for authenticating MCP requests */
    authToken?: string;

    /** Persistent data directory (repos, state) — must be on a volume */
    dataDir: string;

    // ── Embedding ──────────────────────────────────────────────
    embeddingProvider: 'OpenAI' | 'VoyageAI' | 'Gemini' | 'Ollama';
    embeddingModel: string;

    openaiApiKey?: string;
    openaiBaseUrl?: string;
    voyageaiApiKey?: string;
    geminiApiKey?: string;
    geminiBaseUrl?: string;
    ollamaModel?: string;
    ollamaHost?: string;

    // ── Vector DB ──────────────────────────────────────────────
    milvusAddress?: string;
    milvusToken?: string;

    // ── Reranker (future) ──────────────────────────────────────
    voyageaiRerankerApiKey?: string;
}

function getDefaultModel(provider: string): string {
    switch (provider) {
        case 'OpenAI': return 'text-embedding-3-small';
        case 'VoyageAI': return 'voyage-code-3';
        case 'Gemini': return 'gemini-embedding-001';
        case 'Ollama': return 'nomic-embed-text';
        default: return 'text-embedding-3-small';
    }
}

function env(key: string): string | undefined {
    return process.env[key];
}

export function loadConfig(): AceIndexConfig {
    const provider = (env('EMBEDDING_PROVIDER') || 'VoyageAI') as AceIndexConfig['embeddingProvider'];
    const model = provider === 'Ollama'
        ? (env('OLLAMA_MODEL') || env('EMBEDDING_MODEL') || getDefaultModel(provider))
        : (env('EMBEDDING_MODEL') || getDefaultModel(provider));

    return {
        port: parseInt(env('PORT') || '3000', 10),
        authToken: env('ACE_AUTH_TOKEN'),
        dataDir: env('ACE_DATA_DIR') || '/data/ace',

        embeddingProvider: provider,
        embeddingModel: model,

        openaiApiKey: env('OPENAI_API_KEY'),
        openaiBaseUrl: env('OPENAI_BASE_URL'),
        voyageaiApiKey: env('VOYAGEAI_API_KEY'),
        geminiApiKey: env('GEMINI_API_KEY'),
        geminiBaseUrl: env('GEMINI_BASE_URL'),
        ollamaModel: env('OLLAMA_MODEL'),
        ollamaHost: env('OLLAMA_HOST'),

        milvusAddress: env('MILVUS_ADDRESS'),
        milvusToken: env('MILVUS_TOKEN'),

        voyageaiRerankerApiKey: env('VOYAGEAI_RERANKER_API_KEY'),
    };
}

export function logConfig(cfg: AceIndexConfig): void {
    console.log(`[ACE] Configuration:`);
    console.log(`[ACE]   Port: ${cfg.port}`);
    console.log(`[ACE]   Auth: ${cfg.authToken ? 'enabled' : 'disabled'}`);
    console.log(`[ACE]   Data dir: ${cfg.dataDir}`);
    console.log(`[ACE]   Embedding: ${cfg.embeddingProvider} / ${cfg.embeddingModel}`);
    console.log(`[ACE]   Milvus: ${cfg.milvusAddress || (cfg.milvusToken ? '[auto-resolve]' : '[not configured]')}`);
}
