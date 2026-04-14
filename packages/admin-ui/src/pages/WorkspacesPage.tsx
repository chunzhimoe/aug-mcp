import { useState, useEffect, useCallback } from "react";
import { getWorkspaces, addWorkspace, deleteWorkspace, startIndex } from "../api";
import { Plus, Trash2, Play, RefreshCw, FolderOpen } from "lucide-react";

interface WorkspaceEntry {
    workspaceId: string;
    name: string;
    description: string;
    localPath: string;
    createdAt: string;
    updatedAt: string;
}

export default function WorkspacesPage() {
    const [workspaces, setWorkspaces] = useState<WorkspaceEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [showAdd, setShowAdd] = useState(false);
    const [name, setName] = useState("");
    const [description, setDescription] = useState("");
    const [adding, setAdding] = useState(false);
    const [actionLoading, setActionLoading] = useState<string | null>(null);
    const [error, setError] = useState("");

    const fetchWorkspaces = useCallback(async () => {
        try {
            const data = await getWorkspaces();
            setWorkspaces(data.workspaces || []);
        } catch (e: any) {
            setError(e.message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchWorkspaces(); }, [fetchWorkspaces]);

    const handleAdd = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim()) return;
        setAdding(true);
        setError("");
        try {
            await addWorkspace(name.trim(), description.trim() || undefined);
            setName("");
            setDescription("");
            setShowAdd(false);
            await fetchWorkspaces();
        } catch (e: any) {
            setError(e.message);
        } finally {
            setAdding(false);
        }
    };

    const handleDelete = async (wsId: string) => {
        if (!confirm(`Delete workspace "${wsId}" and its index?`)) return;
        setActionLoading(wsId);
        try {
            await deleteWorkspace(wsId);
            await fetchWorkspaces();
        } catch (e: any) {
            setError(e.message);
        } finally {
            setActionLoading(null);
        }
    };

    const handleIndex = async (wsId: string) => {
        setActionLoading(wsId);
        try {
            await startIndex(wsId);
            await fetchWorkspaces();
        } catch (e: any) {
            setError(e.message);
        } finally {
            setActionLoading(null);
        }
    };

    if (loading) {
        return <div className="p-6 text-gray-500">Loading workspaces...</div>;
    }

    return (
        <div className="p-6">
            <div className="flex items-center justify-between mb-6">
                <h1 className="text-lg font-semibold text-gray-900">Workspaces</h1>
                <div className="flex gap-2">
                    <button
                        onClick={fetchWorkspaces}
                        className="flex items-center gap-1 px-3 py-1.5 text-sm text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors cursor-pointer"
                    >
                        <RefreshCw className="h-3.5 w-3.5" /> Refresh
                    </button>
                    <button
                        onClick={() => setShowAdd(!showAdd)}
                        className="flex items-center gap-1 px-3 py-1.5 text-sm text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors cursor-pointer"
                    >
                        <Plus className="h-3.5 w-3.5" /> Add Workspace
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
                        <label className="block text-sm font-medium text-gray-700 mb-1">Name</label>
                        <input
                            type="text"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="my-project"
                            className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            autoFocus
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Description (optional)</label>
                        <input
                            type="text"
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="Project description"
                            className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                    </div>
                    <div className="flex gap-2">
                        <button
                            type="submit"
                            disabled={adding}
                            className="px-4 py-2 text-sm text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                        >
                            {adding ? "Creating..." : "Create Workspace"}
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

            {workspaces.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                    <FolderOpen className="h-8 w-8 mx-auto mb-2 text-gray-300" />
                    <p>No workspaces registered yet.</p>
                    <p className="text-sm mt-1">Create a workspace to push files via the sync API.</p>
                </div>
            ) : (
                <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-sm">
                        <thead className="bg-gray-50 border-b border-gray-200">
                            <tr>
                                <th className="text-left px-4 py-3 font-medium text-gray-600">ID</th>
                                <th className="text-left px-4 py-3 font-medium text-gray-600">Name</th>
                                <th className="text-left px-4 py-3 font-medium text-gray-600">Description</th>
                                <th className="text-left px-4 py-3 font-medium text-gray-600">Created</th>
                                <th className="text-left px-4 py-3 font-medium text-gray-600">Updated</th>
                                <th className="text-right px-4 py-3 font-medium text-gray-600">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {workspaces.map((ws) => (
                                <tr key={ws.workspaceId} className="hover:bg-gray-50">
                                    <td className="px-4 py-3 font-mono text-xs text-gray-700">{ws.workspaceId}</td>
                                    <td className="px-4 py-3 text-gray-800 font-medium">{ws.name}</td>
                                    <td className="px-4 py-3 text-gray-500 max-w-xs truncate">{ws.description || "-"}</td>
                                    <td className="px-4 py-3 text-gray-500 text-xs">{new Date(ws.createdAt).toLocaleString()}</td>
                                    <td className="px-4 py-3 text-gray-500 text-xs">{new Date(ws.updatedAt).toLocaleString()}</td>
                                    <td className="px-4 py-3 text-right">
                                        <div className="flex gap-1 justify-end">
                                            <button
                                                onClick={() => handleIndex(ws.workspaceId)}
                                                disabled={actionLoading === ws.workspaceId}
                                                title="Start indexing"
                                                className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded disabled:opacity-50 cursor-pointer"
                                            >
                                                <Play className="h-3.5 w-3.5" />
                                            </button>
                                            <button
                                                onClick={() => handleDelete(ws.workspaceId)}
                                                disabled={actionLoading === ws.workspaceId}
                                                title="Delete workspace"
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
