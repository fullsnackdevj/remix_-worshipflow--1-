/** Shared background for the loading, sign-in and waiting-for-approval screens. */
export default function SignInBackdrop() {
    return (
        <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none bg-[#030108]">
            {/* Full screen on phones. On wider screens the portrait picture sits in the middle and fades into the sides. */}
            <img
                src="/signin-bg.webp"
                alt=""
                className="block mx-auto h-full w-full object-cover sm:w-auto sm:max-w-none sm:[mask-image:linear-gradient(90deg,transparent,#000_20%,#000_80%,transparent)]"
            />
            {/* Keeps the words readable over the bright curves */}
            <div className="absolute inset-0 bg-black/25" />
        </div>
    );
}
