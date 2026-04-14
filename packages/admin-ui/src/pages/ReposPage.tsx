import { useState, useEffect, useCallback } from "react";
import { getRepos, addRepo, deleteRepo, startIndex } from "../api";
import { Plus, Trash2, Play, RefreshCw, GitBranch } from "lucide-react";

interface RepoEntry {
    repoId: string;
    gitUrl: string;
    branch: string;
    localPath: string;
    status: string;
    errorMessage?: string;
    lastUpdated: string;
}

export default function ReposPage() {
    const [repos, setRepos] = useState<RepoEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [showAdd, setShowAdd] = useState(false);
    const [gitUrl, setGitUrl] = useState("");
    const [branch, setBranch] = useState("");
    const [adding, setAdding] = useState(false);
    const [actionLoading, setActionLoading] = useState<string | null>(null);
    const [error, setError] = useState("");

    const fetchRepos = useCallback(async () => {
        try {
            const data = await getRepos();
            setRepos(data.repos || []);
        } catch (e: any) {
            setError(e.message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchRepos(); }, [fetchRepos]);

    const handleAdd = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!gitUrl.trim()) return;
        setAdding(true);
        setError("");
        try {
            await addRepo(gitUrl.trim(), branch.trim() || undefined);
            setGitUrl("");
            setBranch("");
            setShowAdd(false);
            await fetchRepos();
        } catch (e: any) {
            setError(e.message);
        } finally {
            setAdding(false);
        }
    };

    const handleDelete = async (repoId: string) => {
        if (!confirm(`Delete repo "${repoId}" and its index?`)) return;
        setActionLoading(repoId);
        try {
            await deleteRepo(repoId);
            await fetchRepos();
        } catch (e: any) {
            setError(e.message);
        } finally {
            setActionLoading(null);
        }
    };

    const handleIndex = async (repoId: string) => {
        setActionLoading(repoId);
        try {
            await startIndex(repoId);
            await fetchRepos();
        } catch (e: any) {
            setError(e.message);
        } finally {
            setActionLoading(null);
        }
    };

    const statusColor = (s: string) => {
        switch (s) {
            case "cloned": return "bg-green-100 text-green-700";
            case "cloning": return "bg-yellow-100 text-yellow-700";
            case "error": return "bg-red-100 text-red-700";
            default: return "bg-gray-100 text-gray-600";
        }
    };

    if (loading) {
        return <div className="p-6 text-gray-500">Loading repos...</div>;
    }

    return (
        <div className="p-6">
            <div className="flex items-center justify-between mb-6">
                <h1 className="text-lg font-semibold text-gray-900">Git Repositories</h1>
                <div className="flex gap-2">
                    <button
                        onClick={fetchRepos}
                        className="flex items-center gap-1 px-3 py-1.5 text-sm text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors cursor-pointer"
                    >
                        <RefreshCw className="h-3.5 w-3.5" /> Refresh
                    </button>
                    <button
                        onClick={() => setShowAdd(!showAdd)}
                        className="flex items-center gap-1 px-3 py-1.5 text-sm text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors cursor-pointer"
                    >
                        <Plus className="h-3.5 w-3.5" /> Add Repo
                    </button>
                </div>
            </div>

            {error && (
                <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-700">
                    {error}
                    <button onClick={() => setError("")} className="ml-2 underline cursor-pointer">dismiss</button>
                </div>
            )}

            {showAdd && (
                <form onSubmit={handleAdd} className="mb-6 p-4 bg-white border border-gray-200 rounded-lg space-y-3">
                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Git URL</label>
                        <input
                            type="text"
                            value={gitUrl}
                            onChange={(e) => setGitUrl(e.target.value)}
                            placeholder="https://github.com/user/repo.git"
                            className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            autoFocus
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Branch (optional)</label>
                        <input
                            type="text"
                            value={branch}
                            onChange={(e) => setBranch(e.target.value)}
                            placeholder="auto-detect from remote HEAD"
                            className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                    </div>
                    <div className="flex gap-2">
                        <button
                            type="submit"
                            disabled={adding}
                            className="px-4 py-2 text-sm text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                        >
                            {adding ? "Cloning..." : "Register & Clone"}
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowAdd(false)}
                            className="px-4 py-2 text-sm text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 cursor-pointer"
                        >
                            Cancel
                        </button>
                    </div>
                </form>
            )}

            {repos.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                    <GitBranch className="h-8 w-8 mx-auto mb-2 text-gray-300" />
                    <p>No repositories registered yet.</p>
                    <p className="text-sm mt-1">Click "Add Repo" to get started.</p>
                </div>
            ) : (
                <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-sm">
                        <thead className="bg-gray-50 border-b border-gray-200">
                            <tr>
                                <th className="text-left px-4 py-3 font-medium text-gray-600">Repo ID</th>
                                <th className="text-left px-4 py-3 font-medium text-gray-600">Git URL</th>
                                <th className="text-left px-4 py-3 font-medium text-gray-600">Branch</th>
                                <th className="text-left px-4 py-3 font-medium text-gray-600">Status</th>
                                <th className="text-left px-4 py-3 font-medium text-gray-600">Last Updated</th>
                                <th className="text-right px-4 py-3 font-medium text-gray-600">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {repos.map((repo) => (
                                <tr key={repo.repoId} className="hover:bg-gray-50">
                                    <td className="px-4 py-3 font-mono text-xs text-gray-700">{repo.repoId}</td>
                                    <td className="px-4 py-3 text-gray-600 max-w-xs truncate">{repo.gitUrl}</td>
                                    <td className="px-4 py-3 text-gray-600">{repo.branch}</td>
                                    <td className="px-4 py-3">
                                        <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${statusColor(repo.status)}`}>
                                            {repo.status}
                                        </span>
                                        {repo.errorMessage && (
                                            <p className="text-xs text-red-500 mt-1 max-w-xs truncate" title={repo.errorMessage}>
                                                {repo.errorMessage}
                                            </p>
                                        )}
                                    </td>
                                    <td className="px-4 py-3 text-gray-500 text-xs">
                                        {new Date(repo.lastUpdated).toLocaleString()}
                                    </td>
                                    <td className="px-4 py-3 text-right">
                                        <div className="flex gap-1 justify-end">
                                            <button
                                                onClick={() => handleIndex(repo.repoId)}
                                                disabled={actionLoading === repo.repoId}
                                                title="Start indexing"
                                                className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded disabled:opacity-50 cursor-pointer"
                                            >
                                                <Play className="h-3.5 w-3.5" />
                                            </button>
                                            <button
                                                onClick={() => handleDelete(repo.repoId)}
                                                disabled={actionLoading === repo.repoId}
                                                title="Delete repo"
                                                className="p-1.5 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded disabled:opacity-50 cursor-pointer"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
