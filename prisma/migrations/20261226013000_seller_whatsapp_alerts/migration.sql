CREATE TABLE seller_whatsapp_alerts (
  seller_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  locale text NOT NULL,
  enabled_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE seller_whatsapp_outbox (
  seller_id integer NOT NULL REFERENCES seller_whatsapp_alerts(seller_id) ON DELETE CASCADE,
  booking_id integer NOT NULL REFERENCES test_drive_bookings(id) ON DELETE CASCADE,
  revision bigint GENERATED ALWAYS AS IDENTITY,
  changed_at timestamptz NOT NULL DEFAULT now(),
  run_after timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  PRIMARY KEY (seller_id, booking_id)
);
CREATE INDEX seller_whatsapp_due_idx ON seller_whatsapp_outbox(run_after);

-- Consent is tied to the profile number at the time of subscription.
CREATE FUNCTION revoke_changed_seller_whatsapp() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM seller_whatsapp_alerts WHERE seller_id = NEW.id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER revoke_changed_seller_whatsapp
AFTER UPDATE OF phone_number ON users
FOR EACH ROW WHEN (OLD.phone_number IS DISTINCT FROM NEW.phone_number)
EXECUTE FUNCTION revoke_changed_seller_whatsapp();

CREATE FUNCTION queue_seller_whatsapp_booking() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.status, OLD.start_date, OLD.end_date)
      IS NOT DISTINCT FROM (NEW.status, NEW.start_date, NEW.end_date) THEN
    RETURN NULL;
  END IF;
  INSERT INTO seller_whatsapp_outbox (seller_id, booking_id)
  SELECT a.seller_id, NEW.id
  FROM seller_test_drive_properties p
  JOIN seller_whatsapp_alerts a ON a.seller_id = p.seller_id
  WHERE p.id = NEW.property_id
    AND p.property_table = canonical_test_drive_property_table(NEW.property_table)
  FOR KEY SHARE OF a
  ON CONFLICT (seller_id, booking_id) DO UPDATE
    SET revision = DEFAULT, changed_at = now(), run_after = now(), attempts = 0;
  RETURN NULL;
END;
$$;
CREATE TRIGGER queue_seller_whatsapp_booking
AFTER INSERT OR UPDATE OF status, start_date, end_date ON test_drive_bookings
FOR EACH ROW EXECUTE FUNCTION queue_seller_whatsapp_booking();
