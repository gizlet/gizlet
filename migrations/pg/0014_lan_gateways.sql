-- Persistent LAN Gateways and user-level mutual-consent memberships (src/gateways.ts).
create table "lanGateway" (
  "id"              text primary key,
  "ownerUserId"     text not null references "user"("id") on delete cascade,
  "name"            text not null,
  "joinCode"        text not null unique,
  "acceptApplies"   boolean not null default true,
  "maxDevices"      integer not null default 32,
  "rev"             integer not null default 1,
  "hostSessionId"   text references "session"("id") on delete set null,
  "hostEndpointId"  text,
  "hostDirectAddrs" text,
  "hostSeenAt"      timestamptz,
  "createdAt"       timestamptz not null default now(),
  "updatedAt"       timestamptz not null default now()
);
create index "lanGateway_owner_idx" on "lanGateway" ("ownerUserId");

create table "lanGatewayMember" (
  "gatewayId"   text not null references "lanGateway"("id") on delete cascade,
  "userId"      text not null references "user"("id") on delete cascade,
  "role"        text not null default 'member',
  "status"      text not null,
  "invitedBy"   text references "user"("id") on delete set null,
  "kickedAt"    timestamptz,
  "createdAt"   timestamptz not null default now(),
  "updatedAt"   timestamptz not null default now(),
  primary key ("gatewayId", "userId")
);
create index "lanGatewayMember_user_idx" on "lanGatewayMember" ("userId", "status");
