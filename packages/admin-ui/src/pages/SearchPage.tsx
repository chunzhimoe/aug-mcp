import { useState, useEffect } from "react";
import { searchCode, getRepos, getWorkspaces } from "../api";
import { Search, Code, FileText } from "lucide-react";

interface SourceOption {
    id: string;
    type: "repo" | "workspace";
    label: string;
}

interface SearchResult {
    relativePath: string;
    startLine: number;
    endLine: number;
    content: string;
    language: string;
    score: number;
}

export default function SearchPage() {
    const [sources, setSources] = useState<SourceOption[]>([]);
    const [selectedSource, setSelectedSource] = useState("");
    const [query, setQuery] = useState("");
    const [limit, setLimit] = useState(10);
    const [extFilter, setExtFilter] = useState("");
    const [results, setResults] = useState<SearchResult[]>([]);
    const [rawResponse, setRawResponse] = useState<string>("");
    const [searching, setSearching] = useState(false);
    const [error, setError] = useState("");
    const [showRaw, setShowRaw] = useState(false);
    const [searchTime, setSearchTime] = useState<number | null>(null);

    useEffect(() => {
        (async () => {
            try {
                const [repoData, wsData] = await Promise.all([getRepos(), getWorkspaces()]);
                const opts: SourceOption[] = [];
                for (const r of repoData.repos || []) {
                    opts.push({ id: r.repoId, type: "repo", label: `[repo] ${r.gitUrl}` });
                }
                for (const w of wsData.workspaces || []) {
                    opts.push({ id: w.workspaceId, type: "workspace", label: `[workspace] ${w.name}` });
                }
                setSources(opts);
                if (opts.length > 0 && !selectedSource) {
                    setSelectedSource(opts[0].id);
                }
            } catch (e: any) {
                setError(e.message);
            }
        })();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const handleSearch = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!query.trim() || !selectedSource) return;
        setSearching(true);
        setError("");
        setResults([]);
        setRawResponse("");
        setSearchTime(null);

        const selected = sources.find((s) => s.id === selectedSource);
        if (!selected) return;

        const extensions = extFilter
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);

        const t0 = performance.now();
        try {
            const params: Record<string, unknown> = {
                query: query.trim(),
                limit,
            };
            if (selected.type === "repo") params.repoId = selected.id;
            else params.workspaceId = selected.id;
            if (extensions.length > 0) params.extensionFilter = extensions;

            const data = await searchCode(params as any);
            const elapsed = performance.now() - t0;
            setSearchTime(elapsed);
            setRawResponse(JSON.stringify(data, null, 2));

            // Parse MCP-style text response into structured results
            const parsed = parseSearchResults(data);
            setResults(parsed);
        } catch (e: any) {
            setError(e.message);
        } finally {
            setSearching(false);
        }
    };

    // Parse the MCP text response format into structured results
    function parseSearchResults(data: any): SearchResult[] {
        // If the response is already structured with results array
        if (data.results && Array.isArray(data.results)) {
            return data.results;
        }

        // Parse from MCP text format: "1. [lang] path:startLine-endLine\n```lang\ncontent\n```"
        const text = data?.content?.[0]?.text || (typeof data === "string" ? data : "");
        if (!text) return [];

        const results: SearchResult[] = [];
        const pattern = /(\d+)\.\s+\[(\w+)\]\s+(.+?):(\d+)-(\d+)\s*\n```\w*\n([\s\S]*?)```/g;
        let match;
        while ((match = pattern.exec(text)) !== null) {
            results.push({
                relativePath: match[3],
                language: match[2],
                startLine: parseInt(match[4]),
                endLine: parseInt(match[5]),
                content: match[6].trim(),
                score: 0,
            });
        }
        return results;
    }

    return (
        <div className="p-6">
            <h1 className="text-lg font-semibold text-gray-900 mb-6">Search Debug</h1>

            <form onSubmit={handleSearch} className="bg-white border border-gray-200 rounded-lg p-4 mb-6 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Source</label>
                        <select
                            value={selectedSource}
                            onChange={(e) => setSelectedSource(e.target.value)}
                            className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                        >
                            {sources.length === 0 && <option value="">No sources available</option>}
                            {sources.map((s) => (
                                <option key={s.id} value={s.id}>{s.label}</option>
                            ))}
                        </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Limit</label>
                            <input
                                type="number"
                                value={limit}
                                onChange={(e) => setLimit(Math.min(50, Math.max(1, parseInt(e.target.value) || 10)))}
                                min={1}
                                max={50}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Extensions</label>
                            <input
                                type="text"
                                value={extFilter}
                                onChange={(e) => setExtFilter(e.target.value)}
                                placeholder=".ts, .py"
                                className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                        </div>
                    </div>
                </div>
                <div className="flex gap-3">
                    <div className="flex-1">
                        <label className="block text-sm font-medium text-gray-700 mb-1">Query</label>
                        <input
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Natural language search query..."
                            className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            autoFocus
                        />
                    </div>
                    <div className="flex items-end">
                        <button
                            type="submit"
                            disabled={searching || !query.trim() || !selectedSource}
                            className="flex items-center gap-1 px-4 py-2 text-sm text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                        >
                            <Search className="h-3.5 w-3.5" />
                            {searching ? "Searching..." : "Search"}
                        </button>
                    </div>
                </div>
            </form>

            {error && (
                <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-700">
                    {error}
                </div>
            )}

            {/* Results header */}
            {(results.length > 0 || rawResponse) && (
                <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-3 text-sm text-gray-600">
                        <span>{results.length} result{results.length !== 1 ? "s" : ""}</span>
                        {searchTime != null && (
                            <span className="text-gray-400">({(searchTime / 1000).toFixed(2)}s)</span>
                        )}
                    </div>
                    <button
                        onClick={() => setShowRaw(!showRaw)}
                        className="text-sm text-blue-600 hover:underline cursor-pointer"
                    >
                        {showRaw ? "Hide Raw Response" : "Show Raw Response"}
                    </button>
                </div>
            )}

            {/* Raw response */}
            {showRaw && rawResponse && (
                <pre className="mb-4 p-3 bg-gray-900 text-gray-100 text-xs rounded-lg overflow-x-auto max-h-64 overflow-y-auto">
                    {rawResponse}
                </pre>
            )}

            {/* Structured results */}
            <div className="space-y-3">
                {results.map((r, i) => (
                    <div key={i} className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                        <div className="flex items-center gap-2 px-4 py-2 bg-gray-50 border-b border-gray-200">
                            <FileText className="h-3.5 w-3.5 text-gray-400" />
                            <span className="text-sm font-medium text-gray-700">{r.relativePath}</span>
                            <span className="text-xs text-gray-400">L{r.startLine}-{r.endLine}</span>
                            <span className="ml-auto flex items-center gap-1 text-xs text-gray-400">
                                <Code className="h-3 w-3" /> {r.language}
                            </span>
                            {r.score > 0 && (
                                <span className="text-xs px-1.5 py-0.5 bg-blue-50 text-blue-600 rounded">
                                    {(r.score * 100).toFixed(1)}%
                                </span>
                            )}
                        </div>
                        <pre className="p-3 text-xs overflow-x-auto bg-gray-900 text-gray-100 max-h-64 overflow-y-auto">
                            <code>{r.content}</code>
                        </pre>
                    </div>
                ))}
            </div>
        </div>
    );
}
