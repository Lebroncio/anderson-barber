-- AlterTable
ALTER TABLE "Booking" ADD COLUMN "stripeCheckoutSessionId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Booking_stripeCheckoutSessionId_key" ON "Booking"("stripeCheckoutSessionId");

-- Um horário ativo por barbearia: impede duas reservas no mesmo horário mesmo com pedidos simultâneos.
CREATE UNIQUE INDEX "Booking_barbershopId_date_active_key" ON "Booking"("barbershopId", "date") WHERE "cancelled" IS NOT TRUE;
