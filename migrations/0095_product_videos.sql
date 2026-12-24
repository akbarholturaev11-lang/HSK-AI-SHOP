-- One short product video for the HSK AI limit window (PLAN S12.04g).
--
-- The video belongs to a product, not to a SKU. The file never changes after
-- it is stored: another file is another row with another id. A product has at
-- most one approved video and at most one waiting for review; the older one is
-- RETIRED by the same statement that replaces it, and no row is ever deleted.
CREATE TABLE product_videos (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'vid_*' AND length(id) = 26),
  product_id TEXT NOT NULL REFERENCES products (id),
  object_key TEXT NOT NULL UNIQUE CHECK (object_key GLOB 'video/*.mp4' AND length(object_key) <= 128),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 20971520),
  -- Read by the server from the file itself, rounded up.
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds BETWEEN 5 AND 120),
  -- Interface languages of the learners who may see it, in one fixed order.
  languages TEXT NOT NULL DEFAULT '[]' CHECK (languages IN (
    '[]', '["tj"]', '["ru"]', '["uz"]', '["tj","ru"]', '["tj","uz"]', '["ru","uz"]', '["tj","ru","uz"]')),
  rights_state TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (rights_state IN ('UNKNOWN', 'VERIFIED_OWNED', 'VERIFIED_SUPPLIER_LICENSE', 'DENIED')),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'BLOCKED', 'RETIRED')),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 160),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL,
  -- Backstop: only a video with verified rights and a language may be shown.
  CHECK (status <> 'APPROVED' OR (rights_state IN ('VERIFIED_OWNED', 'VERIFIED_SUPPLIER_LICENSE') AND languages <> '[]'))
);

CREATE UNIQUE INDEX product_videos_one_approved ON product_videos (product_id) WHERE status = 'APPROVED';
CREATE UNIQUE INDEX product_videos_one_waiting ON product_videos (product_id) WHERE status IN ('PENDING', 'BLOCKED');

CREATE TRIGGER product_videos_replace_waiting
BEFORE INSERT ON product_videos
WHEN NEW.status IN ('PENDING', 'BLOCKED')
BEGIN
  UPDATE product_videos
  SET status = 'RETIRED', revision = revision + 1, last_operation_key = NEW.last_operation_key, updated_at = NEW.updated_at
  WHERE product_id = NEW.product_id AND status IN ('PENDING', 'BLOCKED');
END;

CREATE TRIGGER product_videos_replace_approved
BEFORE UPDATE OF status ON product_videos
WHEN NEW.status = 'APPROVED' AND OLD.status <> 'APPROVED'
BEGIN
  UPDATE product_videos
  SET status = 'RETIRED', revision = revision + 1, last_operation_key = NEW.last_operation_key, updated_at = NEW.updated_at
  WHERE product_id = NEW.product_id AND id <> NEW.id AND status = 'APPROVED';
END;

CREATE TRIGGER product_videos_retired_is_final
BEFORE UPDATE ON product_videos
WHEN OLD.status = 'RETIRED'
BEGIN
  SELECT RAISE(ABORT, 'a retired product video stays retired');
END;

CREATE TRIGGER product_videos_file_is_fixed
BEFORE UPDATE OF id, product_id, object_key, sha256, byte_size, duration_seconds ON product_videos
BEGIN
  SELECT RAISE(ABORT, 'a product video file is replaced, never changed');
END;

CREATE TRIGGER product_videos_no_delete
BEFORE DELETE ON product_videos
BEGIN
  SELECT RAISE(ABORT, 'product videos are retired, never deleted');
END;

-- The last catalog snapshot sent to HSK AI and its result (PLAN S14.03a), for
-- the owner to read. Never holds the token or the catalog.
CREATE TABLE parent_snapshot_state (
  id TEXT PRIMARY KEY NOT NULL CHECK (id = 'catalog'),
  attempted_at TEXT,
  accepted_at TEXT,
  outcome TEXT CHECK (outcome IS NULL OR outcome IN ('accepted', 'stale', 'expired', 'rejected', 'unavailable')),
  offers INTEGER CHECK (offers IS NULL OR offers BETWEEN 0 AND 500),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL
);

INSERT INTO parent_snapshot_state (id, last_operation_key) VALUES ('catalog', 'migration_0095_product_videos');
