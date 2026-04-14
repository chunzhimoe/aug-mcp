import { useState, useEffect } from "react";
import { Routes, Route, NavLink, Navigate } from "react-router-dom";
import {
    Database,
    FolderSearch,
    ListTodo,
    Search,
    Settings,
    LogOut,
    Activity,
} from "lucide-react";
import { checkAuthRequired, verifyToken } from "./api";
import ReposPage from "./pages/ReposPage";
import WorkspacesPage from "./pages/WorkspacesPage";
import JobsPage from "./pages/JobsPage";
import SearchPage from "./pages/SearchPage";
import ConfigPage from "./pages/ConfigPage";
import LoginPage from "./pages/LoginPage";

function App() {
    const [authed, setAuthed] = useState(false);
    const [loading, setLoading] = useState(true);
    const [authRequired, setAuthRequired] = useState(true);

    useEffect(() => {
        (async () => {
            const required = await checkAuthRequired();
            setAuthRequired(required);
            if (!required) {
                setAuthed(true);
                setLoading(false);
                return;
            }
            const token = localStorage.getItem("ace_token");
            if (token) {
                const ok = await verifyToken(token);
                if (ok) {
                    setAuthed(true);
                } else {
                    localStorage.removeItem("ace_token");
                }
            }
            setLoading(false);
        })();
    }, []);

    const handleLogin = async (token: string) => {
        const ok = await verifyToken(token);
        if (ok) {
            localStorage.setItem("ace_token", token);
            setAuthed(true);
            return true;
        }
        return false;
    };

    const handleLogout = () => {
        localStorage.removeItem("ace_token");
        setAuthed(false);
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-screen bg-gray-50">
                <div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full" />
            </div>
        );
    }

    if (!authed) {
        return <LoginPage onLogin={handleLogin} />;
    }

    const navItems = [
        { to: "/repos", icon: Database, label: "Repos" },
        { to: "/workspaces", icon: FolderSearch, label: "Workspaces" },
        { to: "/jobs", icon: ListTodo, label: "Jobs" },
        { to: "/search", icon: Search, label: "Search" },
        { to: "/config", icon: Settings, label: "Config" },
    ];

    return (
        <div className="flex h-screen bg-gray-50">
            {/* Sidebar */}
            <aside className="w-56 bg-gray-900 text-gray-300 flex flex-col">
                <div className="flex items-center gap-2 px-4 py-4 border-b border-gray-700">
                    <Activity className="h-5 w-5 text-blue-400" />
                    <span className="font-semibold text-white text-sm">ACE Index Admin</span>
                </div>
                <nav className="flex-1 py-2">
                    {navItems.map((item) => (
                        <NavLink
                            key={item.to}
                            to={item.to}
                            className={({ isActive }) =>
                                `flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                                    isActive
                                        ? "bg-gray-800 text-white border-r-2 border-blue-400"
                                        : "hover:bg-gray-800 hover:text-white"
                                }`
                            }
                        >
                            <item.icon className="h-4 w-4" />
                            {item.label}
                        </NavLink>
                    ))}
                </nav>
                {authRequired && (
                    <button
                        onClick={handleLogout}
                        className="flex items-center gap-3 px-4 py-3 text-sm text-gray-400 hover:text-white hover:bg-gray-800 border-t border-gray-700 transition-colors cursor-pointer"
                    >
                        <LogOut className="h-4 w-4" />
                        Logout
                    </button>
                )}
            </aside>

            {/* Main content */}
            <main className="flex-1 overflow-auto">
                <Routes>
                    <Route path="/repos" element={<ReposPage />} />
                    <Route path="/workspaces" element={<WorkspacesPage />} />
                    <Route path="/jobs" element={<JobsPage />} />
                    <Route path="/search" element={<SearchPage />} />
                    <Route path="/config" element={<ConfigPage />} />
                    <Route path="*" element={<Navigate to="/repos" replace />} />
                </Routes>
            </main>
        </div>
    );
}

export default App;
