"use client";

import { useEffect, useRef, useState } from "react";
import { getNaveTickets, recoverNaveTicket, refreshNaveTicket } from "@/actions/pos/nave";

const labels: Record<string, string> = {
    CREATING: "Preparando QR", PENDING: "Esperando el pago", REVIEW: "Creación sin confirmar · revisar antes de cobrar",
    PAID_REVIEW: "Pago confirmado · cierre pendiente. No volver a cobrar",
    EXPIRED: "Vencido", FAILED: "Rechazado", PAID: "Venta cerrada",
};

export function NaveTickets({ version, onPaid }: { version: number; onPaid: () => void }) {
    const [tickets, setTickets] = useState<Awaited<ReturnType<typeof getNaveTickets>>>([]);
    const [recoveryMessage, setRecoveryMessage] = useState("");
    const [error, setError] = useState("");
    const notify = useRef(onPaid);
    const lastPaid = useRef<string | undefined>(undefined);
    useEffect(() => { notify.current = onPaid; }, [onPaid]);
    useEffect(() => {
        let mounted = true;
        let timer: ReturnType<typeof setTimeout>;
        let nextProviderCheck = 0;
        async function poll() {
            let delay = 15000;
            try {
                const rows = await getNaveTickets();
                if (!mounted) return;
                setTickets(rows);
                setError("");
                const paid = rows.find(t => t.saleNumber)?.saleNumber;
                if (paid && lastPaid.current !== paid) { lastPaid.current = paid; notify.current(); }
                const pending = rows.find(t => t.status === "PENDING" || t.status === "PAID_REVIEW");
                if (pending) {
                    delay = 3500;
                    if (Date.now() >= nextProviderCheck) {
                        nextProviderCheck = Date.now() + 20000;
                        const result = await refreshNaveTicket(pending.id);
                        if (mounted && !result.ok) setError(result.error);
                    }
                }
            } catch { if (mounted) setError("No se pudo actualizar el estado de Nave."); }
            if (mounted) timer = setTimeout(poll, delay);
        }
        void poll();
        return () => { mounted = false; clearTimeout(timer); };
    }, [version]);
    if (!tickets.length && !error) return null;
    return <section aria-label="Tickets Nave" aria-live="polite" className="max-h-28 overflow-y-auto rounded border px-3 py-1 text-sm">
        {tickets.map(t => <div key={t.id}><p>QR Nave · ${t.amount.toLocaleString("es-AR")} · {labels[t.status]} {t.saleNumber}
            {t.fiscalState && t.fiscalState !== "ISSUED" && " · Factura pendiente"}
        </p>{(t.status === "REVIEW" || t.status === "CREATING") && <details>
            <summary>Recuperar intención</summary>
            <p>Referencia del ticket: {t.id}</p>
            <form onSubmit={async event => {
                event.preventDefault();
                const intentId = String(new FormData(event.currentTarget).get("intentId") || "");
                try {
                    const result = await recoverNaveTicket(t.id, intentId);
                    setRecoveryMessage(result.ok ? "Intención verificada." : result.error);
                } catch { setRecoveryMessage("No se pudo recuperar la intención."); }
            }}><label>ID de intención de Nave <input required name="intentId" /></label>
                <button className="underline">Verificar intención</button></form>
        </details>}</div>)}{recoveryMessage && <p>{recoveryMessage}</p>}{error && <p>{error}</p>}
    </section>;
}
