import { useAuth } from "./AuthContext";

export default function AccessDenied() {
    const { user, logOut, requestState, requestAccess } = useAuth();

    return (
        <div className="min-h-screen bg-gray-950 flex flex-col items-center justify-center px-4">
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[400px] h-[400px] bg-red-600/10 rounded-full blur-3xl" />
            </div>
            <div className="relative z-10 w-full max-w-sm flex flex-col items-center gap-6 text-center">
                <img src="/icon-192x192.png" alt="WorshipFlow" className="w-20 h-20 opacity-60" />
                <div>
                    <h1 className="text-2xl font-bold text-white">Access Denied</h1>
                    <p className="text-gray-400 mt-2 text-sm">
                        Your account (<span className="text-indigo-400">{user?.email}</span>) is not approved to access WorshipFlow.
                    </p>
                    <p className="text-gray-500 mt-3 text-sm" role="status">
                        {requestState === "sending" && "Sending your access request..."}
                        {requestState === "sent" && "Your request was sent. Please wait for your worship team admin to approve it."}
                        {requestState === "failed" && "We couldn't send your access request. Try again, or contact your worship team admin."}
                        {requestState === "approved" && "Your account is already approved. Reload to continue."}
                    </p>
                </div>
                {requestState === "failed" && (
                    <button
                        onClick={requestAccess}
                        className="px-6 py-2.5 bg-indigo-600 text-white rounded-xl hover:bg-indigo-500 text-sm font-medium transition-colors"
                    >
                        Send request again
                    </button>
                )}
                {requestState === "approved" && (
                    <button
                        onClick={() => window.location.reload()}
                        className="px-6 py-2.5 bg-indigo-600 text-white rounded-xl hover:bg-indigo-500 text-sm font-medium transition-colors"
                    >
                        Reload
                    </button>
                )}
                <button
                    onClick={logOut}
                    className="px-6 py-2.5 bg-gray-800 text-gray-300 rounded-xl hover:bg-gray-700 text-sm font-medium transition-colors"
                >
                    Sign out
                </button>
            </div>
        </div>
    );
}
