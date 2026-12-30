CREATE TABLE "test_drive_messages" (
  "id" SERIAL PRIMARY KEY,
  "booking_id" INTEGER NOT NULL REFERENCES "test_drive_bookings" ("id") ON DELETE CASCADE,
  "seller_id" INTEGER NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
  "buyer_id" INTEGER NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
  "from_seller" BOOLEAN NOT NULL,
  "topic" TEXT NOT NULL CHECK ("topic" IN ('arrival','keys','parking','delay','ready','confirmed')),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "test_drive_messages_booking_id_id_idx" ON "test_drive_messages" ("booking_id", "id");
