ALTER TABLE "seller_crm_activities"
  ADD COLUMN "timer_minutes" INTEGER,
  ADD COLUMN "timer_mode" TEXT,
  ADD COLUMN "timer_locale" TEXT,
  ADD COLUMN "timer_notified_at" TIMESTAMPTZ,
  ADD CONSTRAINT "seller_crm_timer_valid" CHECK (
    (timer_minutes IS NULL AND timer_mode IS NULL AND timer_locale IS NULL)
    OR (timer_minutes IS NOT NULL AND timer_minutes BETWEEN 1 AND 527039
      AND timer_mode IS NOT NULL AND timer_mode IN ('push', 'sound')
      AND timer_locale IS NOT NULL AND due_at IS NOT NULL AND kind <> 'note')
  );

CREATE INDEX "seller_crm_pending_timers_idx" ON "seller_crm_activities" ("due_at")
  WHERE timer_mode = 'push' AND completed_at IS NULL AND timer_notified_at IS NULL;
