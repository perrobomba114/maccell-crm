export function PreviousDiagnosis({ diagnosis }: { diagnosis?: string | null }) {
    if (!diagnosis?.trim()) return null;

    return (
        <section className="min-w-0 space-y-1.5 rounded-xl border border-blue-500/30 bg-blue-500/10 p-3.5">
            <h3 className="text-xs font-bold text-blue-700 dark:text-blue-300">
                Diagnóstico técnico anterior
            </h3>
            <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{diagnosis}</p>
        </section>
    );
}
