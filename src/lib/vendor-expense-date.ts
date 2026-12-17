import { formatArgentinaDate } from "./date-utils";

export function vendorExpenseDate({ date, view }: { date?: string; view?: string }, now = new Date()) {
    if (view === "all") return undefined;
    return date || formatArgentinaDate(now);
}
