import { useEffect, useState } from "react";
import { joinName } from "./join";
import SignInBackdrop from "./SignInBackdrop";
import { useAuth } from "./AuthContext";

export default function LoginPage() {
    const { signInWithGoogle } = useAuth();
    // Set when the person opened a church's invite link
    const [church, setChurch] = useState<string | null>(null);
    useEffect(() => { joinName().then(setChurch); }, []);

    return (
        <div className="relative min-h-[100dvh] flex flex-col items-center justify-center px-7 py-16 text-center">
            <SignInBackdrop />

            <div className={`relative z-10 w-full flex flex-col items-center [text-shadow:0_1px_12px_#000a] ${church ? "max-w-[360px] px-[22px] py-7 rounded-2xl bg-gray-900/90 border border-white/10" : "max-w-[340px]"}`}>
                {/* The logo file already has its own rounded corners */}
                <img src="/icon-192x192.png" alt="WorshipFlow" className="w-[92px] h-[92px]" />
                <h1 className="mt-5 text-2xl font-extrabold text-white tracking-tight">{church ? `Join ${church} on WorshipFlow` : "WorshipFlow"}</h1>
                <p className="mt-2 text-[13.5px] text-gray-300">{church ? `Schedules, songs and team chat for the ${church} worship team.` : "Worship Team Management"}</p>

                <button
                    onClick={signInWithGoogle}
                    className={`${church ? "mt-5" : "mt-10"} w-full min-h-[52px] flex items-center justify-center gap-2.5 px-4 bg-white text-gray-900 text-[14.5px] font-extrabold rounded-[17px] hover:bg-gray-100 active:scale-95 transition-all duration-150 shadow-lg [text-shadow:none]`}
                >
                        {/* Google Icon */}
                        <svg className="w-5 h-5" viewBox="0 0 24 24">
                            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                        </svg>
                        Continue with Google
                </button>

                <p className="mt-3.5 text-[11.5px] text-gray-300">{church ? "Your church admin approves each new member." : "Access is restricted to approved team members only."}</p>
                <a href="/privacy" className="mt-1 inline-flex items-center min-h-[36px] text-[11.5px] font-bold text-gray-200 underline">Privacy</a>
            </div>

            <p className="absolute z-10 bottom-[calc(env(safe-area-inset-bottom,0px)+22px)] inset-x-0 text-[11.5px] text-gray-400">
                ICLC Worship Team &copy; {new Date().getFullYear()}
            </p>
        </div>
    );
}
