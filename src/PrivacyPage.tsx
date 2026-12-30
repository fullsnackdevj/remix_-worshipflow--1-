// What WorshipFlow keeps about people, at /privacy. Public, so it can be read before signing in.
// Keep it in step with erasePerson.ts.
const NOTICE = [
    ["What does WorshipFlow keep?", "Your name, Google email and photo. What you add to your profile, such as phone number and birthday. Your schedules, leave requests, chat messages, notes and Bible notes. Which phone or computer should get your notifications."],
    ["Why?", "To sign you in, plan services, let your team reach you and send you notifications."],
    ["Who can see it?", "People in your church. Other churches can't see it. The song library is shared by all churches. The person who runs WorshipFlow manages the database and can reach it for support."],
    ["Which other companies handle it?", "Google stores the data and signs you in. Netlify runs the website. Some features send text or pictures to Google's AI to read them, and emails go out through Resend."],
    ["Can I have it removed?", "Yes. Ask your church admin. Your account and personal records are erased. Past schedules and things you wrote for the team stay, without your name. Copies in backups made earlier are not changed."],
];

export default function PrivacyPage() {
    return (
        <div className="h-[100dvh] overflow-y-auto no-scrollbar bg-gray-50 dark:bg-gray-900">
            <main className="max-w-[640px] mx-auto px-4 pt-[calc(env(safe-area-inset-top,0px)+20px)] pb-10">
                <a href="/" className="inline-flex items-center min-h-[44px] text-sm font-bold text-indigo-600 dark:text-indigo-300">Back to WorshipFlow</a>
                <h1 className="mt-2 text-2xl font-extrabold text-gray-900 dark:text-white">Privacy</h1>
                {NOTICE.map(([question, answer]) => (
                    <section key={question} className="mt-5">
                        <h2 className="text-[15px] font-extrabold text-gray-900 dark:text-white">{question}</h2>
                        <p className="mt-1 text-sm leading-relaxed text-gray-600 dark:text-gray-400">{answer}</p>
                    </section>
                ))}
            </main>
        </div>
    );
}
