import { formatArgentinaDate } from "@/lib/date-utils";
import type { AdminRepairsResult } from "@/types/admin-repairs";

export type WarrantyRejections = NonNullable<AdminRepairsResult["rejections"]>;

export function WarrantyRejectionsList({ rejections, isPending, onOpenRepair }: {
    rejections: WarrantyRejections;
    isPending: boolean;
    onOpenRepair: (repairId: string) => void;
}) {
    return (
        <section aria-label="Resultados de garantías rechazadas" aria-busy={isPending}>
            {rejections.length === 0 ? (
                <p className="py-8 text-center text-muted-foreground">No hay garantías rechazadas con estos filtros.</p>
            ) : (
                <ul className="divide-y rounded-lg border">
                    {rejections.map(row => (
                        <li key={row.id} className="grid gap-2 p-4 md:grid-cols-[1fr_1fr_1fr_2fr]">
                            <div><span className="block text-xs text-muted-foreground">Ticket</span>
                                <button className="font-semibold underline" onClick={() => void onOpenRepair(row.repairId)}>{row.ticket}</button>
                            </div>
                            <div><span className="block text-xs text-muted-foreground">Técnico</span>{row.technician ?? "Sin registro"}</div>
                            <div><span className="block text-xs text-muted-foreground">Fecha del rechazo</span>
                                <time dateTime={row.date.toISOString()}>{formatArgentinaDate(row.date, "dd/MM/yyyy HH:mm")}</time>
                            </div>
                            <div className="min-w-0"><span className="block text-xs text-muted-foreground">Motivo</span>
                                <p className="whitespace-pre-wrap break-words">{row.reason}</p>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
