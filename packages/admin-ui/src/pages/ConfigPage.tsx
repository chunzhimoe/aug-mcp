import { useState, useEffect } from "react";
import { getConfig, updateConfig, getSystemInfo } from "../api";
import { Save, RefreshCw, Server } from "lucide-react";

interface ConfigField {
    key: string;
    label: string;
    envVar: string;
    sensitive: boolean;
    group: string;
    type: "text" | "select" | "number";
    options?: string[];
    placeholder?: string;
}

const CONFIG_FIELDS: ConfigField[] = [
    // Auth
    { key: "authToken", label: "Auth Token", envVar: "ACE_AUTH_TOKEN", sensitive: true, group: "Authentication", type: "text", placeholder: "Bearer token for API access" },
    // Embedding
    { key: "embeddingProvider", label: "Provider", envVar: "EMBEDDING_PROVIDER", sensitive: false, group: "Embedding", type: "select", options: ["VoyageAI", "OpenAI", "Gemini", "Ollama"] },
    { key: "embeddingModel", label: "Model", envVar: "EMBEDDING_MODEL", sensitive: false, group: "Embedding", type: "text", placeholder: "Auto-detected per provider" },
    { key: "openaiApiKey", label: "OpenAI API Key", envVar: "OPENAI_API_KEY", sensitive: true, group: "Embedding", type: "text" },
    { key: "openaiBaseUrl", label: "OpenAI Base URL", envVar: "OPENAI_BASE_URL", sensitive: false, group: "Embedding", type: "text" },
    { key: "voyageaiApiKey", label: "VoyageAI API Key", envVar: "VOYAGEAI_API_KEY", sensitive: true, group: "Embedding", type: "text" },
    { key: "geminiApiKey", label: "Gemini API Key", envVar: "GEMINI_API_KEY", sensitive: true, group: "Embedding", type: "text" },
    { key: "geminiBaseUrl", label: "Gemini Base URL", envVar: "GEMINI_BASE_URL", sensitive: false, group: "Embedding", type: "text" },
    { key: "ollamaModel", label: "Ollama Model", envVar: "OLLAMA_MODEL", sensitive: false, group: "Embedding", type: "text", placeholder: "nomic-embed-text" },
    { key: "ollamaHost", label: "Ollama Host", envVar: "OLLAMA_HOST", sensitive: false, group: "Embedding", type: "text", placeholder: "http://127.0.0.1:11434" },
    // Vector DB
    { key: "milvusAddress", label: "Milvus Address", envVar: "MILVUS_ADDRESS", sensitive: false, group: "Vector Database", type: "text", placeholder: "localhost:19530" },
    { key: "milvusToken", label: "Milvus Token", envVar: "MILVUS_TOKEN", sensitive: true, group: "Vector Database", type: "text" },
    // Reranker
    { key: "voyageaiRerankerApiKey", label: "Reranker API Key", envVar: "VOYAGEAI_RERANKER_API_KEY", sensitive: true, group: "Reranker", type: "text" },
];

interface SystemInfo {
    version: string;
    uptime: number;
    nodeVersion: string;
    memoryUsage: { rss: number; heapUsed: number; heapTotal: number };
    repos: number;
    workspaces: number;
}

export default function ConfigPage() {
    const [config, setConfig] = useState<Record<string, any>>({});
    const [edits, setEdits] = useState<Record<string, string>>({});
    const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    const fetchAll = async () => {
        try {
            const [cfgData, sysData] = await Promise.all([getConfig(), getSystemInfo()]);
            setConfig(cfgData.config || {});
            setSystemInfo(sysData);
        } catch (e: any) {
            setError(e.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { fetchAll(); }, []);

    const handleEdit = (key: string, value: string) => {
        setEdits((prev) => ({ ...prev, [key]: value }));
    };

    const handleSave = async () => {
        if (Object.keys(edits).length === 0) return;
        setSaving(true);
        setError("");
        setSuccess("");
        try {
            // Only send non-empty changes; filter out unchanged fields
            const payload: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(edits)) {
                if (v !== "" && v !== config[k]) {
                    payload[k] = v;
                }
            }
            if (Object.keys(payload).length === 0) {
                setSuccess("No changes to save.");
                setSaving(false);
                return;
            }
            const data = await updateConfig(payload);
            setSuccess(data.message || `Saved ${data.changed?.length || 0} field(s). ${data.reloaded ? "Core services reloaded." : ""}`);
            setConfig(data.config || config);
            setEdits({});
        } catch (e: any) {
            setError(e.message);
        } finally {
            setSaving(false);
        }
    };

    const getDisplayValue = (field: ConfigField): string => {
        if (edits[field.key] !== undefined) return edits[field.key];
        const val = config[field.key];
        if (val === undefined || val === null) return "";
        return String(val);
    };

    const isDirty = Object.keys(edits).length > 0;

    const formatUptime = (seconds: number) => {
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = Math.floor(seconds % 60);
        return `${h}h ${m}m ${s}s`;
    };

    const formatBytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1) + " MB";

    if (loading) {
        return <div className="p-6 text-gray-500">Loading configuration...</div>;
    }

    const groups = [...new Set(CONFIG_FIELDS.map((f) => f.group))];

    return (
        <div className="p-6">
            <div className="flex items-center justify-between mb-6">
                <h1 className="text-lg font-semibold text-gray-900">Configuration</h1>
                <div className="flex gap-2">
                    <button
                        onClick={fetchAll}
                        className="flex items-center gap-1 px-3 py-1.5 text-sm text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors cursor-pointer"
                    >
                        <RefreshCw className="h-3.5 w-3.5" /> Refresh
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={!isDirty || saving}
                        className="flex items-center gap-1 px-3 py-1.5 text-sm text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                        <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : "Save Changes"}
                    </button>
                </div>
            </div>

            {error && (
                <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-700">
                    {error}
                    <button onClick={() => setError("")} className="ml-2 underline cursor-pointer">dismiss</button>
                </div>
            )}

            {success && (
                <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded-md text-sm text-green-700">
                    {success}
                    <button onClick={() => setSuccess("")} className="ml-2 underline cursor-pointer">dismiss</button>
                </div>
            )}

            {/* System Info */}
            {systemInfo && (
                <div className="mb-6 bg-white border border-gray-200 rounded-lg p-4">
                    <div className="flex items-center gap-2 mb-3">
                        <Server className="h-4 w-4 text-gray-400" />
                        <h2 className="text-sm font-semibold text-gray-700">System Info</h2>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                        <div>
                            <span className="text-gray-400 text-xs">Version</span>
                            <p className="font-mono text-gray-700">{systemInfo.version}</p>
                        </div>
                        <div>
                            <span className="text-gray-400 text-xs">Uptime</span>
                            <p className="font-mono text-gray-700">{formatUptime(systemInfo.uptime)}</p>
                        </div>
                        <div>
                            <span className="text-gray-400 text-xs">Node</span>
                            <p className="font-mono text-gray-700">{systemInfo.nodeVersion}</p>
                        </div>
                        <div>
                            <span className="text-gray-400 text-xs">Memory</span>
                            <p className="font-mono text-gray-700">{formatBytes(systemInfo.memoryUsage.heapUsed)} / {formatBytes(systemInfo.memoryUsage.heapTotal)}</p>
                        </div>
                        <div>
                            <span className="text-gray-400 text-xs">Repos</span>
                            <p className="font-mono text-gray-700">{systemInfo.repos}</p>
                        </div>
                        <div>
                            <span className="text-gray-400 text-xs">Workspaces</span>
                            <p className="font-mono text-gray-700">{systemInfo.workspaces}</p>
                        </div>
                    </div>
                </div>
            )}

            {/* Config groups */}
            {groups.map((group) => (
                <div key={group} className="mb-6 bg-white border border-gray-200 rounded-lg">
                    <div className="px-4 py-3 border-b border-gray-100">
                        <h2 className="text-sm font-semibold text-gray-700">{group}</h2>
                    </div>
                    <div className="p-4 space-y-4">
                        {CONFIG_FIELDS.filter((f) => f.group === group).map((field) => (
                            <div key={field.key} className="grid grid-cols-3 gap-4 items-start">
                                <div>
                                    <label className="text-sm font-medium text-gray-700">{field.label}</label>
                                    <p className="text-xs text-gray-400 font-mono">{field.envVar}</p>
                                </div>
                                <div className="col-span-2">
                                    {field.type === "select" ? (
                                        <select
                                            value={getDisplayValue(field)}
                                            onChange={(e) => handleEdit(field.key, e.target.value)}
                                            className="w-full px-3 py-1.5 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                                        >
                                            {field.options?.map((opt) => (
                                                <option key={opt} value={opt}>{opt}</option>
                                            ))}
                                        </select>
                                    ) : (
                                        <input
                                            type={field.sensitive ? "password" : "text"}
                                            value={getDisplayValue(field)}
                                            onChange={(e) => handleEdit(field.key, e.target.value)}
                                            placeholder={field.placeholder || ""}
                                            className="w-full px-3 py-1.5 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                                        />
                                    )}
                                    {field.sensitive && config[field.key] && typeof config[field.key] === "string" && config[field.key].includes("****") && edits[field.key] === undefined && (
                                        <p className="text-xs text-gray-400 mt-1">Value is masked. Enter a new value to update.</p>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            ))}

            <div className="text-xs text-gray-400 mt-4">
                <p>Priority: Environment variables &gt; Persisted config &gt; Defaults</p>
                <p>Changing embedding or vector DB settings will trigger a core service reload.</p>
            </div>
        </div>
    );
}
