CREATE TABLE seller_studio_projects (
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  property_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('forecast','deck','campaign')),
  content JSONB NOT NULL,
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (seller_id, property_key, kind)
);

-- A review request is not a debit. Settlement belongs to the payment provider.
CREATE TABLE seller_withdrawal_requests (
  id SERIAL PRIMARY KEY,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cents INTEGER NOT NULL CHECK(cents > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','cancelled','paid','rejected')),
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX seller_withdrawal_one_pending ON seller_withdrawal_requests (seller_id) WHERE status = 'pending';
CREATE INDEX seller_withdrawal_history ON seller_withdrawal_requests (seller_id,created_at);
