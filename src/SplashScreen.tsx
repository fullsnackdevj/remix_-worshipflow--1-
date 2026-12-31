import { useEffect, useState } from "react";
import SignInBackdrop from "./SignInBackdrop";

export default function SplashScreen() {
    const [showText, setShowText] = useState(false);

    useEffect(() => {
        const t = setTimeout(() => setShowText(true), 350); // text fades in after logo
        return () => clearTimeout(t);
    }, []);

    return (
        <div className="fixed inset-0 flex flex-col items-center justify-center z-[9999]">
            <SignInBackdrop />

            {/* Main content */}
            <div className="relative flex flex-col items-center gap-6">

                {/* Logo */}
                <div
                    style={{
                        animation: "splashLogoIn 0.7s cubic-bezier(0.34, 1.56, 0.64, 1) forwards",
                        opacity: 0,
                    }}
                >
                    {/* The logo file already has its own rounded corners */}
                    <img src="/icon-192x192.png" alt="WorshipFlow" style={{ width: "92px", height: "92px" }} />
                </div>

                {/* App name + tagline */}
                <div
                    className="text-center flex flex-col items-center gap-1.5"
                    style={{
                        animation: showText
                            ? "splashTextIn 0.6s cubic-bezier(0.22, 1, 0.36, 1) forwards"
                            : "none",
                        opacity: 0,
                    }}
                >
                    <h1
                        style={{
                            fontSize: "28px",
                            fontWeight: 700,
                            letterSpacing: "-0.5px",
                            background: "linear-gradient(135deg, #ffffff 0%, #c4b5fd 100%)",
                            WebkitBackgroundClip: "text",
                            WebkitTextFillColor: "transparent",
                            backgroundClip: "text",
                            fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
                        }}
                    >
                        WorshipFlow
                    </h1>
                    <p
                        style={{
                            fontSize: "13px",
                            color: "#d1d5db",
                            letterSpacing: "0.04em",
                            fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
                        }}
                    >
                        Glorifying God in Every Flow
                    </p>
                </div>
            </div>

            {/* Spinner while signing in and loading */}
            <div aria-label="Loading" role="status" className="relative mt-9 w-7 h-7 rounded-full border-[3px] border-white/15 border-t-indigo-400 animate-spin motion-reduce:animate-none" />

            {/* Bottom: copyright */}
            <p
                className="absolute bottom-[calc(env(safe-area-inset-bottom,0px)+22px)] inset-x-0 text-center text-[11.5px] text-gray-400"
                style={{ opacity: showText ? 1 : 0, transition: "opacity 0.6s ease" }}
            >
                ICLC Worship Team &copy; {new Date().getFullYear()}
            </p>

            {/* Keyframe injection */}
            <style>{`
        @keyframes splashLogoIn {
          from { opacity: 0; transform: scale(0.6); }
          to   { opacity: 1; transform: scale(1); }
        }
        @keyframes splashTextIn {
          from { opacity: 0; transform: translateY(12px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>
        </div>
    );
}
