CREATE TABLE "nave_notification_receipts" (
    "environment" VARCHAR(10) NOT NULL CHECK ("environment" IN ('sandbox', 'produccion')),
    "paymentId" VARCHAR(128) NOT NULL,
    "externalPaymentId" VARCHAR(36),
    "firstReceivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReceivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("environment", "paymentId")
);
