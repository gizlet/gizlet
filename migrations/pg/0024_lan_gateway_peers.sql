-- Ephemeral member peer direct endpoints for zero-relay UDP hole-punching (src/gateways.ts).
create table "lanGatewayPeer" (
  "gatewayId"   text not null references "lanGateway"("id") on delete cascade,
  "userId"      text not null references "user"("id") on delete cascade,
  "endpointId"  text not null,
  "directAddrs" text not null,
  "client"      text not null default 'gizlet-cli',
  "seenAt"      timestamptz not null default now(),
  primary key ("gatewayId", "userId", "endpointId")
);
create index "lanGatewayPeer_gateway_seen_idx" on "lanGatewayPeer" ("gatewayId", "seenAt" desc);
create index "lanGatewayPeer_seen_idx" on "lanGatewayPeer" ("seenAt");
