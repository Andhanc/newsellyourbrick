-- Align clean installs with testDriveBookingQueries.ensureTable on existing installations.
ALTER TABLE "test_drive_bookings" ADD COLUMN IF NOT EXISTS "buyer_contact_channel" TEXT,
ADD COLUMN IF NOT EXISTS "exit_feedback_report" TEXT,
ADD COLUMN IF NOT EXISTS "exit_feedback_scheduled_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "exit_feedback_token" TEXT,
ADD COLUMN IF NOT EXISTS "exit_feedback_whatsapp_sent_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "exit_feedback_whatsapp_status" TEXT,
ADD COLUMN IF NOT EXISTS "survey_email_sent_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "survey_email_status" TEXT,
ADD COLUMN IF NOT EXISTS "survey_scheduled_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "survey_token" TEXT,
ADD COLUMN IF NOT EXISTS "survey_whatsapp_sent_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "survey_whatsapp_status" TEXT;
