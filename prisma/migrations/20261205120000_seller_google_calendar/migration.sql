CREATE TABLE seller_google_calendars (
  seller_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  refresh_token text,
  locale text NOT NULL DEFAULT 'en',
  needs_reconnect boolean NOT NULL DEFAULT false,
  oauth_state_hash text UNIQUE,
  oauth_expires_at timestamptz,
  oauth_locale text,
  oauth_native boolean NOT NULL DEFAULT false
);

CREATE TABLE seller_google_calendar_outbox (
  seller_id integer NOT NULL REFERENCES seller_google_calendars(seller_id) ON DELETE CASCADE,
  booking_id integer NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  attempts integer NOT NULL DEFAULT 0,
  run_after timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (seller_id, booking_id)
);

CREATE INDEX seller_google_calendar_outbox_due_idx ON seller_google_calendar_outbox(run_after);

CREATE VIEW seller_test_drive_properties AS
  SELECT id, user_id AS seller_id, title, 'properties_apartments'::text AS property_table FROM properties_apartments
  UNION ALL
  SELECT id, user_id, title, 'properties_houses'::text FROM properties_houses
  UNION ALL
  SELECT id, user_id, title, 'properties'::text FROM properties;

CREATE FUNCTION canonical_test_drive_property_table(source_table text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE source_table
    WHEN 'apartments' THEN 'properties_apartments'
    WHEN 'houses' THEN 'properties_houses'
    ELSE source_table
  END;
$$;

CREATE FUNCTION queue_seller_calendar_booking() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  booking test_drive_bookings;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (OLD.start_date, OLD.end_date, OLD.status) IS NOT DISTINCT FROM
       (NEW.start_date, NEW.end_date, NEW.status) THEN
      RETURN NULL;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    booking := OLD;
  ELSE
    booking := NEW;
  END IF;

  INSERT INTO seller_google_calendar_outbox (seller_id, booking_id)
  SELECT c.seller_id, booking.id
  FROM seller_test_drive_properties p
  JOIN seller_google_calendars c ON c.seller_id = p.seller_id
  WHERE p.id = booking.property_id
    AND p.property_table = canonical_test_drive_property_table(booking.property_table)
    AND (c.refresh_token IS NOT NULL OR c.oauth_expires_at > now())
  FOR KEY SHARE OF c
  ON CONFLICT (seller_id, booking_id) DO UPDATE
    SET revision = seller_google_calendar_outbox.revision + 1, attempts = 0, run_after = now();

  RETURN NULL;
END;
$$;

CREATE TRIGGER queue_seller_calendar_booking
AFTER INSERT OR UPDATE OF status, start_date, end_date OR DELETE ON test_drive_bookings
FOR EACH ROW EXECUTE FUNCTION queue_seller_calendar_booking();
