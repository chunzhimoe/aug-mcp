import { useState, useEffect, useCallback, useRef } from "react";
import { getJobs, startIndex, clearIndex } from "../api";
import { Play, Trash2, RefreshCw, RotateCcw } from "lucide-react";

interface JobEntry {
    sourceId: string;
    sourceType: "repo" | "workspace";
    sourceName: string;
    status: string;
    progress?: number;
    indexedFiles?: number;
    totalChunks?: number;
    errorMessage?: string;
    startedAt?: string;
    updatedAt?: string;
}

export default function JobsPage() {
    const [jobs, setJobs] = useState<JobEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState<string | null>(null);
    const [error, setError] = useState("");
    const [autoRefresh, setAutoRefresh] = useState(true);
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const fetchJobs = useCallback(async () => {
        try {
            const data = await getJobs();
            setJobs(data.jobs || []);
        } catch (e: any) {
            setError(e.message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchJobs(); }, [fetchJobs]);

    // Auto-refresh when any job is in progress
    useEffect(() => {
        if (autoRefresh && jobs.some((j) => j.status === "indexing" || j.status === "queued")) {
            intervalRef.current = setInterval(fetchJobs, 3000);
        } else if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
        }
        return () => {
            if (intervalRef.current) clearInterval(intervalRef.current);
        };
    }, [jobs, autoRefresh, fetchJobs]);

    const handleStart = async (sourceId: string, force = false) => {
        setActionLoading(sourceId);
        try {
            await startIndex(sourceId, force);
            await fetchJobs();
        } catch (e: any) {
            setError(e.message);
        } finally {
            setActionLoading(null);
        }
    };

    const handleClear = async (sourceId: string) => {
        if (!confirm(`Clear index for "${sourceId}"?`)) return;
        setActionLoading(sourceId);
        try {
            await clearIndex(sourceId);
            await fetchJobs();
        } catch (e: any) {
            setError(e.message);
        } finally {
            setActionLoading(null);
        }
    };

    const statusBadge = (status: string) => {
        const map: Record<string, string> = {
            completed: "bg-green-100 text-green-700",
            indexing: "bg-blue-100 text-blue-700",
            queued: "bg-yellow-100 text-yellow-700",
            failed: "bg-red-100 text-red-700",
            limit_reached: "bg-orange-100 text-orange-700",
            not_indexed: "bg-gray-100 text-gray-500",
        };
        return map[status] || "bg-gray-100 text-gray-600";
    };

    if (loading) {
        return <div className="p-6 text-gray-500">Loading jobs...</div>;
    }

    return (
        <div className="p-6">
            <div className="flex items-center justify-between mb-6">
                <h1 className="text-lg font-semibold text-gray-900">Index Jobs</h1>
                <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-sm text-gray-600">
                        <input
                            type="checkbox"
                            checked={autoRefresh}
                            onChange={(e) => setAutoRefresh(e.target.checked)}
                            className="rounded"
                        />
                        Auto-refresh
                    </label>
                    <button
                        onClick={fetchJobs}
                        className="flex items-center gap-1 px-3 py-1.5 text-sm text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors cursor-pointer"
                    >
                        <RefreshCw className="h-3.5 w-3.5" /> Refresh
                    </button>
                </div>
            </div>

            {error && (
                <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-700">
                    {error}
                    <button onClick={() => setError("")} className="ml-2 underline cursor-pointer">dismiss</button>
                </div>
            )}

            {jobs.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                    <p>No sources registered. Add a repo or workspace first.</p>
                </div>
            ) : (
                <div className="space-y-3">
                    {jobs.map((job) => (
                        <div key={job.sourceId} className="bg-white border border-gray-200 rounded-lg p-4">
                            <div className="flex items-center justify-between mb-2">
                                <div className="flex items-center gap-3">
                                    <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${statusBadge(job.status)}`}>
                                        {job.status.replace("_", " ")}
                                    </span>
                                    <span className="text-xs px-1.5 py-0.5 bg-gray-100 text-gray-500 rounded">
                                        {job.sourceType}
                                    </span>
                                    <span className="text-sm font-medium text-gray-800">{job.sourceName}</span>
                                </div>
                                <div className="flex gap-1">
                                    {job.status === "completed" || job.status === "limit_reached" || job.status === "failed" ? (
                                        <button
                                            onClick={() => handleStart(job.sourceId, true)}
                                            disabled={actionLoading === job.sourceId}
                                            title="Force re-index"
                                            className="flex items-center gap-1 px-2 py-1 text-xs text-gray-600 border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
                                        >
                                            <RotateCcw className="h-3 w-3" /> Re-index
                                        </button>
                                    ) : job.status === "not_indexed" ? (
                                        <button
                                            onClick={() => handleStart(job.sourceId)}
                                            disabled={actionLoading === job.sourceId}
                                            title="Start indexing"
                                            className="flex items-center gap-1 px-2 py-1 text-xs text-white bg-blue-600 rounded hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                                        >
                                            <Play className="h-3 w-3" /> Index
                                        </button>
                                    ) : null}
                                    {job.status !== "not_indexed" && job.status !== "indexing" && job.status !== "queued" && (
                                        <button
                                            onClick={() => handleClear(job.sourceId)}
                                            disabled={actionLoading === job.sourceId}
                                            title="Clear index"
                                            className="flex items-center gap-1 px-2 py-1 text-xs text-red-600 border border-red-200 rounded hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                                        >
                                            <Trash2 className="h-3 w-3" /> Clear
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Progress bar */}
                            {(job.status === "indexing" || job.status === "queued") && (
                                <div className="mt-2">
                                    <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
                                        <span>Progress</span>
                                        <span>{(job.progress ?? 0).toFixed(1)}%</span>
                                    </div>
                                    <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                                        <div
                                            className="h-full bg-blue-500 rounded-full transition-all duration-500"
                                            style={{ width: `${job.progress ?? 0}%` }}
                                        />
                                    </div>
                                </div>
                            )}

                            {/* Stats */}
                            <div className="mt-2 flex gap-4 text-xs text-gray-500">
                                <span className="font-mono">{job.sourceId}</span>
                                {job.indexedFiles != null && <span>Files: {job.indexedFiles}</span>}
                                {job.totalChunks != null && <span>Chunks: {job.totalChunks}</span>}
                                {job.updatedAt && <span>Updated: {new Date(job.updatedAt).toLocaleString()}</span>}
                            </div>

                            {job.errorMessage && (
                                <div className="mt-2 p-2 bg-red-50 border border-red-100 rounded text-xs text-red-600">
                                    {job.errorMessage}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
