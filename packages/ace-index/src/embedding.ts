/**
 * Embedding factory — reuses the claude-context-core providers.
 */
import {
    OpenAIEmbedding,
    VoyageAIEmbedding,
    GeminiEmbedding,
    OllamaEmbedding,
    type Embedding,
} from "@zilliz/claude-context-core";
import type { AceIndexConfig } from "./config.js";

export function createEmbedding(cfg: AceIndexConfig): Embedding {
    switch (cfg.embeddingProvider) {
        case 'OpenAI': {
            if (!cfg.openaiApiKey) throw new Error('OPENAI_API_KEY is required');
            return new OpenAIEmbedding({
                apiKey: cfg.openaiApiKey,
                model: cfg.embeddingModel,
                ...(cfg.openaiBaseUrl && { baseURL: cfg.openaiBaseUrl }),
            });
        }
        case 'VoyageAI': {
            if (!cfg.voyageaiApiKey) throw new Error('VOYAGEAI_API_KEY is required');
            return new VoyageAIEmbedding({
                apiKey: cfg.voyageaiApiKey,
                model: cfg.embeddingModel,
            });
        }
        case 'Gemini': {
            if (!cfg.geminiApiKey) throw new Error('GEMINI_API_KEY is required');
            return new GeminiEmbedding({
                apiKey: cfg.geminiApiKey,
                model: cfg.embeddingModel,
                ...(cfg.geminiBaseUrl && { baseURL: cfg.geminiBaseUrl }),
            });
        }
        case 'Ollama': {
            return new OllamaEmbedding({
                model: cfg.embeddingModel,
                host: cfg.ollamaHost,
            });
        }
        default:
            throw new Error(`Unsupported embedding provider: ${cfg.embeddingProvider}`);
    }
}
