-- Written by hand: what an account may do besides its own things (src/roles.ts). Not a Better Auth
-- field, so users can never set it through /api/v1/auth, and it is read fresh on every request.
-- `admin` does everything and manages the others; `editor` writes the blog; `curator` sets apps'
-- visibility.
create table "staffRole" (
  "userId" text not null references "user" ("id") on delete cascade,
  "role" text not null check ("role" in ('admin', 'editor', 'curator')),
  "grantedBy" text,
  "createdAt" timestamptz not null default now(),
  primary key ("userId", "role")
);
