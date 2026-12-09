CREATE TABLE "nave_checkouts" (
    "id" TEXT PRIMARY KEY,
    "branchId" TEXT NOT NULL, "vendorId" TEXT NOT NULL, "shiftId" TEXT NOT NULL,
    "environment" TEXT NOT NULL, "posId" TEXT NOT NULL, "activeSlot" TEXT UNIQUE,
    "intentId" TEXT, "status" TEXT NOT NULL DEFAULT 'CREATING',
    "amountCents" BIGINT NOT NULL CHECK ("amountCents" > 0), "cart" JSONB NOT NULL,
    "saleNumber" TEXT UNIQUE, "fiscalState" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL, UNIQUE ("environment", "intentId")
);
CREATE INDEX "nave_checkouts_shiftId_createdAt_idx" ON "nave_checkouts"("shiftId","createdAt");
