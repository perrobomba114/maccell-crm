import { db } from "@/lib/db";
import { receiveNaveNotification } from "@/lib/nave-webhook";

import { finishNaveCheckout } from "@/lib/nave-checkout";

export async function POST(request: Request, context: { params: Promise<{ environment: string }> }) {
    const { environment } = await context.params;
    return receiveNaveNotification(request, environment, async (env, paymentId, externalPaymentId) => {
        // Concurrent retries share a receipt. A webhook by itself never credits a sale.
        await db.$executeRaw`
            INSERT INTO "nave_notification_receipts" ("environment", "paymentId", "externalPaymentId")
            VALUES (${env}, ${paymentId}, ${externalPaymentId})
            ON CONFLICT ("environment", "paymentId") DO UPDATE
            SET "lastReceivedAt" = GREATEST("nave_notification_receipts"."lastReceivedAt", EXCLUDED."lastReceivedAt")
        `;
        await finishNaveCheckout(env, externalPaymentId, paymentId);
    });
}
