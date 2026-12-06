CREATE TABLE seller_crm_contacts (
  id serial PRIMARY KEY,
  seller_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  buyer_id integer,
  name text NOT NULL,
  email text,
  phone text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (seller_id, id),
  UNIQUE (seller_id, buyer_id)
);

CREATE TABLE seller_crm_properties (
  id serial PRIMARY KEY,
  seller_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  title text NOT NULL,
  location text,
  price double precision,
  currency text NOT NULL DEFAULT 'EUR',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX seller_crm_properties_seller_id_idx ON seller_crm_properties(seller_id);

CREATE TABLE seller_crm_deals (
  id serial PRIMARY KEY,
  seller_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  contact_id integer NOT NULL,
  property_key text,
  intake_key text,
  title text NOT NULL,
  stage text NOT NULL DEFAULT 'new',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (seller_id, id),
  UNIQUE (seller_id, intake_key),
  FOREIGN KEY (seller_id, contact_id) REFERENCES seller_crm_contacts(seller_id, id) ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX seller_crm_deals_seller_contact_idx ON seller_crm_deals(seller_id, contact_id);

CREATE TABLE seller_crm_activities (
  id serial PRIMARY KEY,
  seller_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  deal_id integer,
  kind text NOT NULL,
  title text NOT NULL,
  due_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (seller_id, deal_id) REFERENCES seller_crm_deals(seller_id, id) ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX seller_crm_activities_seller_deal_idx ON seller_crm_activities(seller_id, deal_id);
