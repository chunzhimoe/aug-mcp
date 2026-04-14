import { useState } from "react";
import { Activity, KeyRound } from "lucide-react";

interface LoginPageProps {
    onLogin: (token: string) => Promise<boolean>;
}

export default function LoginPage({ onLogin }: LoginPageProps) {
    const [token, setToken] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!token.trim()) {
            setError("Please enter a token");
            return;
        }
        setLoading(true);
        setError("");
        const ok = await onLogin(token.trim());
        if (!ok) {
            setError("Invalid token");
        }
        setLoading(false);
    };

    return (
        <div className="flex items-center justify-center h-screen bg-gray-50">
            <div className="w-full max-w-sm">
                <div className="bg-white rounded-lg shadow-md p-8">
                    <div className="flex items-center justify-center gap-2 mb-6">
                        <Activity className="h-6 w-6 text-blue-500" />
                        <h1 className="text-xl font-semibold text-gray-900">ACE Index Admin</h1>
                    </div>
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Auth Token
                            </label>
                            <div className="relative">
                                <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                <input
                                    type="password"
                                    value={token}
                                    onChange={(e) => setToken(e.target.value)}
                                    placeholder="Enter ACE_AUTH_TOKEN"
                                    className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                    autoFocus
                                />
                            </div>
                        </div>
                        {error && (
                            <p className="text-sm text-red-600">{error}</p>
                        )}
                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full py-2 px-4 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                            {loading ? "Verifying..." : "Login"}
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
}
