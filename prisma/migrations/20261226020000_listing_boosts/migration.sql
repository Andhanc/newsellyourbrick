CREATE TABLE seller_listing_boosts (
  session_id TEXT PRIMARY KEY,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  property_key TEXT NOT NULL CHECK (property_key ~ '^properties_(apartments|houses):[1-9][0-9]*$'),
  days INTEGER NOT NULL CHECK (days IN (15, 45)),
  cents INTEGER NOT NULL CHECK (cents > 0),
  starts_at TIMESTAMPTZ(3) NOT NULL,
  ends_at TIMESTAMPTZ(3) NOT NULL CHECK (ends_at > starts_at)
);
CREATE INDEX seller_boost_active ON seller_listing_boosts (ends_at);
CREATE INDEX seller_boost_history ON seller_listing_boosts (seller_id, property_key, ends_at);
