-- Cloud storage (src/cloud.ts): each account's cloud profiles, their revisions, and the files
-- uploaded to them. The files are in the CLOUD R2 bucket under users/<userId>/profiles/<id>/.
CREATE TABLE cloud_profile (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  name text NOT NULL,
  -- The newest revision; 0 until the first one.
  revision integer NOT NULL DEFAULT 0,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  -- Deleted: hidden at once, its files are deleted from R2, then the row.
  "deletedAt" timestamptz
);
CREATE INDEX cloud_profile_user ON cloud_profile ("userId");

CREATE TABLE cloud_revision (
  "profileId" text NOT NULL REFERENCES cloud_profile (id) ON DELETE CASCADE,
  revision integer NOT NULL,
  -- The sha256 of the revision's manifest, itself a blob of the profile.
  manifest text NOT NULL,
  files integer NOT NULL,
  bytes bigint NOT NULL,
  -- What made it: the device's own name, and the device flow client of its session.
  device text,
  "clientId" text,
  "restoredFrom" integer,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("profileId", revision)
);

CREATE TABLE cloud_blob (
  "profileId" text NOT NULL REFERENCES cloud_profile (id) ON DELETE CASCADE,
  sha256 text NOT NULL,
  size bigint NOT NULL,
  -- Its R2 key, new for every upload, so deleting one never removes another upload's bytes.
  key text NOT NULL,
  -- Null while it is being uploaded: the row reserves its size in the account's quota until then.
  "uploadedAt" timestamptz,
  -- The newest revision that holds it; null until a revision does.
  "lastRevision" integer,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("profileId", sha256)
);
CREATE INDEX cloud_blob_unused ON cloud_blob ("createdAt") WHERE "lastRevision" IS NULL;

-- R2 keys whose rows are deleted, kept until R2 has deleted them too, so none is ever lost. Their
-- bytes still count against their account's quota until then.
CREATE TABLE cloud_trash (
  key text PRIMARY KEY,
  "userId" text,
  size bigint NOT NULL DEFAULT 0,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cloud_trash_user ON cloud_trash ("userId");
