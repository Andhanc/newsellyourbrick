CREATE TABLE seller_mcp_personal_links (
  id text PRIMARY KEY,
  seller_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('claude', 'chatgpt', 'gemini')),
  expires_at timestamptz NOT NULL
);

CREATE UNIQUE INDEX seller_mcp_personal_links_seller_id_provider_key ON seller_mcp_personal_links(seller_id, provider);
CREATE INDEX seller_mcp_personal_links_expires_at_idx ON seller_mcp_personal_links(expires_at);
