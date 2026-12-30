import { useEffect, useState } from "react";
import { joinName } from "./join";
import SignInBackdrop from "./SignInBackdrop";
import { useAuth } from "./AuthContext";

export default function AccessDenied() {
    const { user, logOut, requestState, requestAccess } = useAuth();
    const [church, setChurch] = useState<string | null>(null);
    useEffect(() => { joinName().then(setChurch); }, []);

    const view = {
        sending: { chip: "Sending", tone: "bg-indigo-500/20 text-indigo-300", title: "Sending your request" },
        sent: { chip: "Waiting for approval", tone: "bg-amber-500/20 text-amber-300", title: "Request sent" },
        failed: { chip: "Not sent", tone: "bg-red-500/20 text-red-300", title: "We couldn't send it" },
        approved: { chip: "Approved", tone: "bg-emerald-500/20 text-emerald-300", title: "You're in" },
    }[requestState];
    const who = <span className="font-extrabold text-indigo-300 break-all">{user?.email}</span>;
    const primary = "w-full min-h-[48px] rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-extrabold transition-colors [text-shadow:none]";

    return (
        <div className="relative min-h-[100dvh] flex flex-col items-center justify-center px-7 py-10 text-center">
            <SignInBackdrop />

            <div className="relative z-10 w-full max-w-[340px] flex flex-col items-center [text-shadow:0_1px_12px_#000a]">
                <img src="/icon-192x192.png" alt="WorshipFlow" className="w-16 h-16" />
                <span className={`mt-5 inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-extrabold ${view.tone}`}>
                    <span className="w-[7px] h-[7px] rounded-full bg-current" />
                    {view.chip}
                </span>
                <h1 className="mt-3 text-2xl font-extrabold text-white tracking-tight">{view.title}</h1>
                <p className="mt-3 text-[13.5px] leading-relaxed text-gray-300" role="status">
                    {requestState === "sending" && <>Sending your access request for {who}...</>}
                    {requestState === "sent" && <>Please wait for {church ? `the ${church} admin` : "your worship team admin"} to approve {who}.</>}
                    {requestState === "failed" && <>Try again, or contact your worship team admin. Signed in as {who}.</>}
                    {requestState === "approved" && <>Your account {who} is already approved. Reload to continue.</>}
                </p>

                <div className="mt-7 w-full flex flex-col gap-3">
                    {requestState === "failed" && (
                        <button onClick={requestAccess} className={primary}>Send request again</button>
                    )}
                    {requestState === "approved" && (
                        <button onClick={() => window.location.reload()} className={primary}>Reload</button>
                    )}
                    <button
                        onClick={logOut}
                        className="w-full min-h-[48px] rounded-2xl bg-white/10 hover:bg-white/20 text-gray-100 text-sm font-extrabold backdrop-blur transition-colors"
                    >
                        Sign out
                    </button>
                </div>
            </div>
        </div>
    );
}
