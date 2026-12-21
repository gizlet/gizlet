import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { createLocalJWKSet, jwtVerify } from "jose";
import pg from "pg";
import { servePGlite } from "../../scripts/pg-server.ts";
import {
  applyToGateway,
  approveGatewayMember,
  clearGatewayEndpoint,
  clearGatewayPeerEndpoint,
  connectToGateway,
  createGateway,
  deleteGateway,
  inviteToGateway,
  listGatewayMembers,
  listGatewayPeers,
  listMyGateways,
  MAX_GATEWAYS_PER_USER,
  MAX_PEERS_PER_USER,
  parseDirectAddr,
  parseDirectAddrs,
  parseEndpointId,
  parseGatewayMemberStatus,
  parseGatewayName,
  parseJoinCode,
  parseMaxDevices,
  parsePeerDirectAddrs,
  PEER_ENDPOINT_TTL_MS,
  pruneExpiredGatewayPeers,
  removeGatewayMember,
  SUBNET_V4,
  updateGateway,
  upsertGatewayEndpoint,
  upsertGatewayPeerEndpoint,
} from "../../src/gateways.ts";
import { GW_TICKET_SECONDS, GW_TICKET_TYP, lanKeys, signGatewayTicket } from "../../src/lan.ts";
import type { Env } from "../../src/env.ts";
import { testEnv } from "./pg-test.ts";

const EP_A = "a".repeat(64);
const EP_B = "b".repeat(64);

test("gateway field validators reject invalid names, ports, virtual subnet, loopback and malformed addrs", () => {
  assert.equal(parseGatewayName("  Weekend   Co-op "), "Weekend Co-op");
  assert.equal(parseGatewayName("   "), null);
  assert.equal(parseGatewayName("x".repeat(49)), null);
  assert.equal(parseMaxDevices(undefined), 32);
  assert.equal(parseMaxDevices(2), 2);
  assert.equal(parseMaxDevices(253), 253);
  assert.equal(parseMaxDevices(1), null);
  assert.equal(parseMaxDevices(254), null);
  assert.equal(parseJoinCode(" gw-ab12 "), "GW-AB12");
  assert.equal(parseJoinCode("bad code!"), null);
  assert.equal(parseEndpointId(EP_A.toUpperCase()), EP_A);
  assert.equal(parseEndpointId("short"), null);
  for (const status of ["pending_admin", "pending_user", "active", "kicked"]) assert.equal(parseGatewayMemberStatus(status), status);
  for (const bad of ["Active", "", "admin", undefined, 1]) assert.equal(parseGatewayMemberStatus(bad), null, String(bad));

  assert.equal(parseDirectAddr("203.0.113.42:51821"), "203.0.113.42:51821");
  assert.equal(parseDirectAddr("10.198.0.1:51821"), "10.198.0.1:51821");
  assert.equal(parseDirectAddr("10.200.0.1:51821"), "10.200.0.1:51821");
  assert.equal(parseDirectAddr("[240E:0390::1]:51821"), "[240e:390::1]:51821");
  for (const bad of [
    "127.0.0.1:51821",
    "10.199.0.1:51821",
    "10.199.0.2:51821",
    "10.199.1.1:51821",
    "10.199.255.1:51822",
    "0.0.0.0:51821",
    "224.0.0.1:51821",
    "169.254.1.1:51821",
    "203.0.113.42:0",
    "203.0.113.42:65536",
    "203.0.113.42:0123",
    "[::1]:51821",
    "[fe80::1]:51821",
    "[ff02::1]:51821",
    "[::ffff:192.0.2.1]:51821",
    "not-an-ip:51821",
  ]) {
    assert.equal(parseDirectAddr(bad), null, bad);
  }
  assert.deepEqual(parseDirectAddrs(["203.0.113.42:51821", "203.0.113.42:51821", "[240e:390::1]:51821"]), [
    "203.0.113.42:51821",
    "[240e:390::1]:51821",
  ]);
  assert.deepEqual(parseDirectAddrs([]), []);
  assert.equal(parsePeerDirectAddrs([]), null);
  assert.deepEqual(parsePeerDirectAddrs(["203.0.113.42:51821", "203.0.113.42:51821"]), ["203.0.113.42:51821"]);
  assert.equal(parseDirectAddrs(Array.from({ length: 17 }, (_, i) => `192.168.1.${i + 1}:51821`)), null);
});

test("gateway EdDSA ticket uses distinct typ and gateway:<id> audience", async () => {
  const pem = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const jwks = await lanKeys(pem);
  const ticket = await signGatewayTicket(pem, {
    gatewayId: "gw_0123456789abcdef",
    sub: "u_alice",
    handle: "alice",
    client: "gizlet-os",
    rev: 4,
  });
  const { payload, protectedHeader } = await jwtVerify(ticket, createLocalJWKSet(jwks), {
    issuer: "gizlet.io",
    audience: "gateway:gw_0123456789abcdef",
    typ: GW_TICKET_TYP,
    algorithms: ["EdDSA"],
  });
  assert.equal(protectedHeader.typ, GW_TICKET_TYP);
  assert.equal(protectedHeader.kid, jwks.keys[0]!.kid);
  assert.equal(payload.sub, "u_alice");
  assert.equal(payload.handle, "alice");
  assert.equal(payload.client, "gizlet-os");
  assert.equal(payload.rev, 4);
  assert.equal(payload.exp! - payload.iat!, GW_TICKET_SECONDS);
  assert.equal(typeof payload.jti, "string");
  assert.equal("device_id" in payload, false);

  // Must not validate as a Wi-Fi Access JWT (wrong typ/aud).
  await assert.rejects(jwtVerify(ticket, createLocalJWKSet(jwks), { issuer: "gizlet.io", typ: "JWT", algorithms: ["EdDSA"] }));
});

test("Postgres 0014_lan_gateways lifecycle: mutual consent, kick/re-invite, single host, tickets, cap & cascade", async () => {
  const database = await PGlite.create(undefined, { extensions: { pg_trgm } });
  const server = await servePGlite(database, 0);
  const pool = new pg.Pool({ connectionString: server.url });
  const pem = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const env = testEnv(pool, { LAN_TICKET_KEY: pem }) as unknown as Env;
  try {
    const migrations = new URL("../../migrations/pg/", import.meta.url);
    for (const file of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
      await pool.query(await readFile(new URL(file, migrations), "utf8"));
    }

    await pool.query(`
      INSERT INTO "user" (id, name, email, "emailVerified", handle) VALUES
        ('u_owner', 'Owner', 'owner@example.test', true, 'owner'),
        ('u_alice', 'Alice', 'alice@example.test', true, 'alice'),
        ('u_bob',   'Bob',   'bob@example.test',   true, 'bob');
      INSERT INTO "session" (id, token, "userId", "clientId", "expiresAt", "updatedAt") VALUES
        ('sess_host', 'tok_host', 'u_owner', 'gizlet-desktop', now() + interval '1 day', now());
    `);

    const created = await createGateway(pool, "u_owner", { name: "Weekend LAN", acceptApplies: true, maxDevices: 32 });
    assert.ok("gateway" in created);
    const gw = created.gateway;
    assert.equal(gw.role, "admin");
    assert.equal(gw.shared, false);
    assert.equal(gw.online, false);
    assert.ok(gw.join_code?.startsWith("GW-"));

    // Offline gateway refuses /connect with gateway_offline.
    const offline = await connectToGateway(env, pool, { id: "u_owner", name: "Owner", handle: "owner" }, "gizlet-os", gw.id);
    assert.deepEqual(offline, { problem: "gateway_offline" });

    // Host brings gateway online; second host conflicts without takeover, succeeds with takeover.
    const up1 = await upsertGatewayEndpoint(pool, "u_owner", "sess_host", gw.id, {
      endpointId: EP_A,
      directAddrs: ["[240e:390::1]:51821", "192.168.1.18:51821"],
      takeover: false,
    });
    assert.ok(!("problem" in up1));
    assert.equal(up1.subnet_v4, SUBNET_V4);
    assert.equal(up1.shared, false);
    assert.equal(up1.rev, 1);

    const conflict = await upsertGatewayEndpoint(pool, "u_owner", null, gw.id, {
      endpointId: EP_B,
      directAddrs: ["203.0.113.5:51821"],
      takeover: false,
    });
    assert.ok("problem" in conflict && conflict.problem === "host_conflict");

    const taken = await upsertGatewayEndpoint(pool, "u_owner", "sess_host", gw.id, {
      endpointId: EP_B,
      directAddrs: ["203.0.113.5:51821"],
      takeover: true,
    });
    assert.ok(!("problem" in taken));

    // Alice applies via join code -> pending_admin -> cannot connect until owner approves.
    const applied = await applyToGateway(pool, "u_alice", gw.join_code!);
    assert.ok(!("problem" in applied) && applied.status === "pending_admin");
    assert.deepEqual(await connectToGateway(env, pool, { id: "u_alice", name: "Alice", handle: "alice" }, "gizlet-os", gw.id), {
      problem: "forbidden",
    });
    // Alice cannot self-approve a pending_admin application.
    assert.deepEqual(await approveGatewayMember(pool, "u_alice", gw.id, "u_alice"), { problem: "forbidden" });
    const approved = await approveGatewayMember(pool, "u_owner", gw.id, "u_alice");
    assert.ok(!("problem" in approved) && approved.status === "active");

    // Now Alice can connect and gateway is marked shared=true.
    const conn = await connectToGateway(env, pool, { id: "u_alice", name: "Alice", handle: "alice" }, "gizlet-os", gw.id);
    assert.ok(!("problem" in conn));
    assert.equal(conn.gateway.shared, true);
    assert.equal(conn.gateway.endpoint_id, EP_B);
    assert.deepEqual(conn.gateway.direct_addrs, ["203.0.113.5:51821"]);

    // Bob is invited by owner -> pending_user -> owner cannot approve on Bob's behalf -> Bob accepts.
    const invited = await inviteToGateway(env, pool, "u_owner", gw.id, "@bob");
    assert.ok(!("problem" in invited) && invited.status === "pending_user");
    assert.deepEqual(await approveGatewayMember(pool, "u_owner", gw.id, "u_bob"), { problem: "forbidden" });
    // Concurrent acceptances on the same gateway serialize cleanly without deadlock.
    await pool.query(`INSERT INTO "user" (id, name, email, "emailVerified", handle) VALUES ('u_carol', 'Carol', 'carol@example.test', true, 'carol')`);
    const invitedCarol = await inviteToGateway(env, pool, "u_owner", gw.id, "@carol");
    assert.ok(!("problem" in invitedCarol) && invitedCarol.status === "pending_user");
    const [bobAccepted, carolAccepted] = await Promise.all([
      approveGatewayMember(pool, "u_bob", gw.id, "u_bob"),
      approveGatewayMember(pool, "u_carol", gw.id, "u_carol"),
    ]);
    assert.ok(!("problem" in bobAccepted) && bobAccepted.status === "active");
    assert.ok(!("problem" in carolAccepted) && carolAccepted.status === "active");
    assert.deepEqual(await removeGatewayMember(pool, "u_carol", gw.id, "u_carol"), { action: "removed", rev: 1 });

    // Dave accepts his invite after the owner read the members: cancelling the invite the owner saw, conditional on
    // that status, removes nobody and says what Dave is now, where an unconditional removal would kick him. Rejecting
    // him as a request fails the same way.
    await pool.query(`INSERT INTO "user" (id, name, email, "emailVerified", handle) VALUES ('u_dave', 'Dave', 'dave@example.test', true, 'dave')`);
    const invitedDave = await inviteToGateway(env, pool, "u_owner", gw.id, "@dave");
    assert.ok(!("problem" in invitedDave) && invitedDave.status === "pending_user");
    const seen = await listGatewayMembers(pool, "u_owner", gw.id);
    assert.ok(!("problem" in seen));
    assert.equal(seen.members.find((m) => m.user_id === "u_dave")?.status, "pending_user");
    const daveAccepted = await approveGatewayMember(pool, "u_dave", gw.id, "u_dave");
    assert.ok(!("problem" in daveAccepted) && daveAccepted.status === "active");
    assert.deepEqual(await removeGatewayMember(pool, "u_owner", gw.id, "u_dave", "pending_user"), { problem: "status_changed", status: "active" });
    assert.deepEqual(await removeGatewayMember(pool, "u_owner", gw.id, "u_dave", "pending_admin"), { problem: "status_changed", status: "active" });
    const afterRace = await listGatewayMembers(pool, "u_owner", gw.id);
    assert.ok(!("problem" in afterRace));
    assert.equal(afterRace.members.find((m) => m.user_id === "u_dave")?.status, "active");
    // While the status is still the one seen, the removal goes ahead: Dave leaves as the member he is, and an invite
    // still open is cancelled.
    assert.deepEqual(await removeGatewayMember(pool, "u_dave", gw.id, "u_dave", "active"), { action: "removed", rev: 1 });
    const invitedAgain = await inviteToGateway(env, pool, "u_owner", gw.id, "@dave");
    assert.ok(!("problem" in invitedAgain) && invitedAgain.status === "pending_user");
    assert.deepEqual(await removeGatewayMember(pool, "u_owner", gw.id, "u_dave", "pending_user"), { action: "removed", rev: 1 });
    // The owner and someone with no membership keep their own answers.
    assert.deepEqual(await removeGatewayMember(pool, "u_owner", gw.id, "u_owner", "active"), { problem: "owner_cannot_leave" });
    assert.deepEqual(await removeGatewayMember(pool, "u_owner", gw.id, "u_dave", "pending_user"), { problem: "not_found" });

    // Owner kicks Alice, as the active member the owner saw -> rev bumps to 2, Alice cannot connect, re-apply, or
    // self-delete kick record.
    const kicked = await removeGatewayMember(pool, "u_owner", gw.id, "u_alice", "active");
    assert.deepEqual(kicked, { action: "kicked", rev: 2 });
    assert.deepEqual(await connectToGateway(env, pool, { id: "u_alice", name: "Alice", handle: "alice" }, "gizlet-os", gw.id), {
      problem: "forbidden",
    });
    assert.deepEqual(await applyToGateway(pool, "u_alice", gw.join_code!), { problem: "kicked" });
    assert.deepEqual(await removeGatewayMember(pool, "u_alice", gw.id, "u_alice"), { problem: "forbidden" });

    // Host heartbeat sees kicked list & new rev.
    const hb = await upsertGatewayEndpoint(pool, "u_owner", "sess_host", gw.id, {
      endpointId: EP_B,
      directAddrs: ["203.0.113.5:51821"],
      takeover: false,
    });
    assert.ok(!("problem" in hb));
    assert.equal(hb.rev, 2);
    assert.equal(hb.kicked.length, 1);
    assert.equal(hb.kicked[0]!.user_id, "u_alice");

    // Admin re-invites kicked Alice -> status pending_user, rev bumps to 3 -> Alice accepts -> clears kickedAt.
    const reinv = await inviteToGateway(env, pool, "u_owner", gw.id, "alice");
    assert.ok(!("problem" in reinv) && reinv.status === "pending_user" && reinv.rev === 3);
    const aliceBack = await approveGatewayMember(pool, "u_alice", gw.id, "u_alice");
    assert.ok(!("problem" in aliceBack) && aliceBack.status === "active");
    const members = await listGatewayMembers(pool, "u_owner", gw.id);
    assert.ok(!("problem" in members));
    const aliceRow = members.members.find((m) => m.user_id === "u_alice");
    assert.equal(aliceRow?.status, "active");
    assert.equal(aliceRow?.kicked_at, null);

    // Bob voluntarily leaves -> row deleted; non-admin cannot view members or reset code.
    assert.deepEqual(await removeGatewayMember(pool, "u_bob", gw.id, "u_bob"), { action: "removed", rev: 3 });
    assert.deepEqual(await listGatewayMembers(pool, "u_alice", gw.id), { problem: "forbidden" });
    assert.deepEqual(await updateGateway(pool, "u_alice", gw.id, { name: "Hijack" }), { problem: "forbidden" });

    // Clear endpoint immediately marks gateway offline.
    await clearGatewayEndpoint(pool, "u_owner", gw.id, EP_A); // mismatched endpoint_id does not clear EP_B
    const stillOnline = await listMyGateways(pool, "u_owner");
    assert.equal(stillOnline.gateways[0]!.online, true);
    await clearGatewayEndpoint(pool, "u_owner", gw.id, EP_B);
    const nowOffline = await listMyGateways(pool, "u_owner");
    assert.equal(nowOffline.gateways[0]!.online, false);

    // Cap of 16 gateways per owner.
    for (let i = 1; i < MAX_GATEWAYS_PER_USER; i++) {
      const r = await createGateway(pool, "u_owner", { name: `GW ${i}`, acceptApplies: false, maxDevices: 8 });
      assert.ok("gateway" in r);
    }
    assert.deepEqual(await createGateway(pool, "u_owner", { name: "GW 17", acceptApplies: false, maxDevices: 8 }), {
      problem: "too_many",
    });

    // Delete gateway works, and deleting owner cascades remaining gateways cleanly.
    assert.deepEqual(await deleteGateway(pool, "u_owner", gw.id), { ok: true });
    await pool.query(`DELETE FROM "user" WHERE id = 'u_owner'`);
    const left = await pool.query(`SELECT count(*)::int AS n FROM "lanGateway"`);
    assert.equal(left.rows[0]!.n, 0);
  } finally {
    await pool.end();
    await server.stop();
    await database.close();
  }
});

test("Postgres 0024_lan_gateway_peers lifecycle: report, connect inline, TTL, per-user cap, kick & clear", async () => {
  const database = await PGlite.create(undefined, { extensions: { pg_trgm } });
  const server = await servePGlite(database, 0);
  const pool = new pg.Pool({ connectionString: server.url });
  const pem = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const env = testEnv(pool, { LAN_TICKET_KEY: pem }) as unknown as Env;
  const EP_HOST = "1".repeat(64);
  const EP_OWNER_HH = "2".repeat(64);
  const EP_ALICE_1 = "3".repeat(64);
  const EP_ALICE_2 = "4".repeat(64);
  const EP_BOB_1 = "5".repeat(64);
  try {
    const migrations = new URL("../../migrations/pg/", import.meta.url);
    for (const file of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
      await pool.query(await readFile(new URL(file, migrations), "utf8"));
    }

    await pool.query(`
      INSERT INTO "user" (id, name, email, "emailVerified", handle) VALUES
        ('u_owner', 'Owner', 'owner@example.test', true, 'owner'),
        ('u_alice', 'Alice', 'alice@example.test', true, 'alice'),
        ('u_bob',   'Bob',   'bob@example.test',   true, 'bob');
      INSERT INTO "session" (id, token, "userId", "clientId", "expiresAt", "updatedAt") VALUES
        ('sess_host', 'tok_host', 'u_owner', 'gizlet-desktop', now() + interval '1 day', now());
    `);

    const created = await createGateway(pool, "u_owner", { name: "Punch LAN", acceptApplies: true, maxDevices: 32 });
    assert.ok("gateway" in created);
    const gw = created.gateway;
    const t0 = Date.now();

    // Pending or non-member cannot report, clear, or list peer endpoints.
    const applied = await applyToGateway(pool, "u_alice", gw.join_code!);
    assert.ok(!("problem" in applied));
    assert.deepEqual(
      await upsertGatewayPeerEndpoint(pool, "u_alice", "gizlet-os", gw.id, { endpointId: EP_ALICE_1, directAddrs: ["203.0.113.10:54321"] }, t0),
      { problem: "forbidden" },
    );
    assert.deepEqual(
      await upsertGatewayPeerEndpoint(pool, "u_bob", "gizlet-os", gw.id, { endpointId: EP_BOB_1, directAddrs: ["203.0.113.11:54321"] }, t0),
      { problem: "forbidden" },
    );
    assert.deepEqual(await listGatewayPeers(pool, "u_alice", gw.id, t0), { problem: "forbidden" });
    assert.deepEqual(await listGatewayPeers(pool, "u_owner", "gw_000000000000", t0), { problem: "not_found" });

    // Approve Alice and invite/accept Bob.
    assert.ok(!("problem" in (await approveGatewayMember(pool, "u_owner", gw.id, "u_alice"))));
    assert.ok(!("problem" in (await inviteToGateway(env, pool, "u_owner", gw.id, "@bob"))));
    assert.ok(!("problem" in (await approveGatewayMember(pool, "u_bob", gw.id, "u_bob"))));

    // Empty directAddrs rejected.
    assert.deepEqual(
      await upsertGatewayPeerEndpoint(pool, "u_alice", "gizlet-os", gw.id, { endpointId: EP_ALICE_1, directAddrs: [] }, t0),
      { problem: "bad_direct_addrs" },
    );

    // Offline /connect with inline peer must fail with gateway_offline and leave no peer row.
    assert.deepEqual(
      await connectToGateway(env, pool, { id: "u_alice", name: "Alice", handle: "alice" }, "gizlet-os", gw.id, {
        now: t0,
        peer: { endpointId: EP_ALICE_1, directAddrs: ["203.0.113.10:54321"] },
      }),
      { problem: "gateway_offline" },
    );
    const emptyBefore = await listGatewayPeers(pool, "u_owner", gw.id, t0);
    assert.ok(!("problem" in emptyBefore) && emptyBefore.peers.length === 0);

    // Standalone PUT /peers/me works even before host registers, and non-admin still cannot list peers.
    const regAlice = await upsertGatewayPeerEndpoint(
      pool,
      "u_alice",
      "gizlet-os",
      gw.id,
      { endpointId: EP_ALICE_1, directAddrs: ["203.0.113.10:54321", "[240e:390::2]:54321"] },
      t0,
    );
    assert.ok(!("problem" in regAlice));
    assert.equal(regAlice.gateway_id, gw.id);
    assert.equal(regAlice.ttl_seconds, PEER_ENDPOINT_TTL_MS / 1000);
    assert.deepEqual(await listGatewayPeers(pool, "u_alice", gw.id, t0), { problem: "forbidden" });

    // Owner brings host online -> heartbeat immediately returns Alice's peer endpoint, and excludes hostEndpointId.
    await upsertGatewayPeerEndpoint(
      pool,
      "u_owner",
      "gizlet-desktop",
      gw.id,
      { endpointId: EP_HOST, directAddrs: ["203.0.113.1:51821"] },
      t0,
    );
    await upsertGatewayPeerEndpoint(
      pool,
      "u_owner",
      "gizlet-os",
      gw.id,
      { endpointId: EP_OWNER_HH, directAddrs: ["203.0.113.2:54321"] },
      t0 + 100,
    );
    const hb = await upsertGatewayEndpoint(
      pool,
      "u_owner",
      "sess_host",
      gw.id,
      { endpointId: EP_HOST, directAddrs: ["203.0.113.1:51821"], takeover: false },
      t0 + 200,
    );
    assert.ok(!("problem" in hb));
    assert.equal(hb.peers.length, 2);
    assert.deepEqual(
      hb.peers.map((p) => [p.user_id, p.endpoint_id, p.client]),
      [
        ["u_owner", EP_OWNER_HH, "gizlet-os"],
        ["u_alice", EP_ALICE_1, "gizlet-os"],
      ],
    );

    // Inline /connect registers Alice's second endpoint alongside returning gateway & ticket.
    const conn = await connectToGateway(env, pool, { id: "u_alice", name: "Alice", handle: "alice" }, "gizlet-os", gw.id, {
      now: t0 + 300,
      peer: { endpointId: EP_ALICE_2, directAddrs: ["203.0.113.10:54322"] },
    });
    assert.ok(!("problem" in conn));
    assert.equal(conn.peer?.endpoint_id, EP_ALICE_2);
    assert.deepEqual(conn.peer?.direct_addrs, ["203.0.113.10:54322"]);

    // Cross-user isolation: Bob reporting EP_ALICE_1 does not overwrite or erase Alice's row.
    const regBobSameId = await upsertGatewayPeerEndpoint(
      pool,
      "u_bob",
      "gizlet-cli",
      gw.id,
      { endpointId: EP_ALICE_1, directAddrs: ["203.0.113.99:40000"] },
      t0 + 400,
    );
    assert.ok(!("problem" in regBobSameId));
    assert.deepEqual(await clearGatewayPeerEndpoint(pool, "u_bob", gw.id, EP_ALICE_1), { ok: true });
    const afterBobClear = await listGatewayPeers(pool, "u_owner", gw.id, t0 + 500);
    assert.ok(!("problem" in afterBobClear));
    assert.ok(afterBobClear.peers.some((p) => p.user_id === "u_alice" && p.endpoint_id === EP_ALICE_1));
    assert.ok(!afterBobClear.peers.some((p) => p.user_id === "u_bob"));

    // Per-user cap (MAX_PEERS_PER_USER): Bob reporting 10 endpoints retains only the newest 8.
    for (let i = 0; i < MAX_PEERS_PER_USER + 2; i++) {
      const ep = i.toString(16).padStart(64, "c");
      const r = await upsertGatewayPeerEndpoint(
        pool,
        "u_bob",
        "gizlet-os",
        gw.id,
        { endpointId: ep, directAddrs: [`203.0.113.20:${50000 + i}`] },
        t0 + 1000 + i * 10,
      );
      assert.ok(!("problem" in r));
    }
    const capped = await listGatewayPeers(pool, "u_owner", gw.id, t0 + 2000);
    assert.ok(!("problem" in capped));
    const bobPeers = capped.peers.filter((p) => p.user_id === "u_bob");
    assert.equal(bobPeers.length, MAX_PEERS_PER_USER);
    assert.equal(bobPeers[0]!.direct_addrs[0], `203.0.113.20:${50000 + MAX_PEERS_PER_USER + 1}`);
    assert.ok(!bobPeers.some((p) => p.direct_addrs[0] === "203.0.113.20:50000"));
    // Even on an identical timestamp tie with a lexicographically smallest endpointId, the newly reported endpoint is retained.
    const smallestEp = "0".repeat(64);
    const sameTick = t0 + 1000 + (MAX_PEERS_PER_USER + 1) * 10;
    assert.ok(
      !("problem" in (await upsertGatewayPeerEndpoint(pool, "u_bob", "gizlet-os", gw.id, { endpointId: smallestEp, directAddrs: ["203.0.113.20:50999"] }, sameTick))),
    );
    const afterTie = await listGatewayPeers(pool, "u_owner", gw.id, t0 + 2000);
    assert.ok(!("problem" in afterTie));
    const bobAfterTie = afterTie.peers.filter((p) => p.user_id === "u_bob");
    assert.equal(bobAfterTie.length, MAX_PEERS_PER_USER);
    assert.ok(bobAfterTie.some((p) => p.endpoint_id === smallestEp));

    // Voluntary clear without endpointId removes all of Bob's peer rows.
    assert.deepEqual(await clearGatewayPeerEndpoint(pool, "u_bob", gw.id), { ok: true });
    const afterBobAllClear = await listGatewayPeers(pool, "u_owner", gw.id, t0 + 2100);
    assert.ok(!("problem" in afterBobAllClear));
    assert.equal(afterBobAllClear.peers.filter((p) => p.user_id === "u_bob").length, 0);

    // Kicking Alice immediately removes all of Alice's peer rows.
    assert.deepEqual(await removeGatewayMember(pool, "u_owner", gw.id, "u_alice", "active"), { action: "kicked", rev: 2 });
    const afterKick = await listGatewayPeers(pool, "u_owner", gw.id, t0 + 2200);
    assert.ok(!("problem" in afterKick));
    assert.equal(afterKick.peers.filter((p) => p.user_id === "u_alice").length, 0);
    assert.equal(
      Number((await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM "lanGatewayPeer" WHERE "userId" = 'u_alice'`)).rows[0]!.n),
      0,
    );

    // TTL boundary: owner's handheld was seen at t0 + 100.
    const atBoundary = await listGatewayPeers(pool, "u_owner", gw.id, t0 + 100 + PEER_ENDPOINT_TTL_MS);
    assert.ok(!("problem" in atBoundary) && atBoundary.peers.length === 1);
    const expired = await listGatewayPeers(pool, "u_owner", gw.id, t0 + 100 + PEER_ENDPOINT_TTL_MS + 1);
    assert.ok(!("problem" in expired) && expired.peers.length === 0);

    // Scheduled cleanup prunes expired rows cleanly.
    const pruned = await pruneExpiredGatewayPeers(pool, t0 + 100 + PEER_ENDPOINT_TTL_MS + 1);
    assert.equal(pruned, 2); // EP_HOST + EP_OWNER_HH
    const remaining = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM "lanGatewayPeer"`);
    assert.equal(remaining.rows[0]!.n, 0);
  } finally {
    await pool.end();
    await server.stop();
    await database.close();
  }
});
