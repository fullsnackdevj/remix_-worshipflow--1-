import React from "react";

/** Shared frame for the app's popups: the sign-in picture across the top with the app logo in its centre. */
export default function PopupCard({ label, z, onBackdrop, footer, children }: {
    label: string;
    /** Tailwind z-index class, e.g. "z-[500]" */
    z: string;
    /** Omit for popups that must be answered */
    onBackdrop?: () => void;
    footer?: React.ReactNode;
    children: React.ReactNode;
}) {
    return (
        <div className={`fixed inset-0 ${z} flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm`} onClick={onBackdrop}>
            <div role="dialog" aria-label={label} onClick={e => e.stopPropagation()}
                className="w-full max-w-[370px] max-h-[92dvh] flex flex-col overflow-hidden rounded-[26px] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl">
                <div className="shrink-0 h-[112px] sm:h-[128px] flex items-center justify-center bg-[#030108] bg-cover"
                    style={{ backgroundImage: "url(/signin-bg.webp)", backgroundPosition: "center 55%" }}>
                    {/* The logo file already has its own rounded corners */}
                    <img src="/icon-192x192.png" alt="WorshipFlow" className="w-[68px] h-[68px] drop-shadow-xl" />
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-5 text-center">{children}</div>
                {footer && <div className="shrink-0 flex flex-col gap-2 px-5 pb-5">{footer}</div>}
            </div>
        </div>
    );
}

export const popupTitle = "text-[19px] font-extrabold leading-snug text-gray-900 dark:text-white break-words";
export const popupText = "mt-1.5 text-[13.5px] leading-relaxed text-gray-500 dark:text-gray-400 break-words";
export const popupPrimary = "w-full min-h-[48px] flex items-center justify-center gap-2 rounded-2xl text-sm font-extrabold text-white bg-indigo-600 hover:bg-indigo-500 transition-colors disabled:opacity-60";
export const popupSecondary = "w-full min-h-[48px] rounded-2xl text-sm font-extrabold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200";
