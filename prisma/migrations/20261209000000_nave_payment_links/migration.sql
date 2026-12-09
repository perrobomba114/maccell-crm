CREATE TABLE "nave_payment_links" (
    "environment" VARCHAR(10) NOT NULL,
    "paymentId" VARCHAR(128) NOT NULL,
    "salePaymentId" TEXT NOT NULL UNIQUE REFERENCES "sale_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "posId" TEXT NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "linkedBy" TEXT NOT NULL,
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("environment", "paymentId")
);
