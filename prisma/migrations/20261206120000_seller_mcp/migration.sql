CREATE TABLE seller_mcp_clients (
  id text PRIMARY KEY,
  name text NOT NULL,
  redirect_uris text[] NOT NULL,
  auth_method text NOT NULL,
  secret_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE seller_mcp_authorizations (
  id text PRIMARY KEY,
  client_id text NOT NULL REFERENCES seller_mcp_clients(id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  state text,
  code_challenge text NOT NULL,
  code_hash text UNIQUE,
  seller_id integer REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE INDEX seller_mcp_authorizations_expires_at_idx ON seller_mcp_authorizations(expires_at);

CREATE TABLE seller_mcp_grants (
  id text PRIMARY KEY,
  refresh_hash text NOT NULL UNIQUE,
  client_id text NOT NULL REFERENCES seller_mcp_clients(id) ON DELETE CASCADE,
  seller_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE INDEX seller_mcp_grants_seller_id_idx ON seller_mcp_grants(seller_id);
CREATE INDEX seller_mcp_grants_expires_at_idx ON seller_mcp_grants(expires_at);
