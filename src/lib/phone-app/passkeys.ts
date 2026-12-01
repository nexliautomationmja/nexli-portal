import { sql } from "drizzle-orm";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL, isoUint8Array } from "@simplewebauthn/server/helpers";
import { db } from "@/db";
import { ensurePhoneAppTables, rowsOf } from "@/lib/phone-app/tables";

/**
 * Face ID sign-in (Dec 1 2026): WebAuthn passkeys kept in the iPhone's
 * keychain, unlocked with Face ID (user verification required). The portal
 * stores only each passkey's public key. Challenges are one-use and last 5
 * minutes. Sign-in goes through NextAuth's "passkey" credentials provider in
 * src/auth.ts, so the session is the same as a password sign-in's.
 */

const CHALLENGE_MINUTES = 5;

export interface RelyingParty {
  rpID: string;
  origin: string;
}

/** Only the portal's own hosts (production, Vercel previews, local) can hold passkeys. */
export function relyingParty(req: Request): RelyingParty | null {
  const url = new URL(req.url);
  const host = (req.headers.get("x-forwarded-host") ?? url.host).split(",")[0].trim().toLowerCase();
  const hostname = host.split(":")[0];
  const proto = (req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")).split(",")[0].trim();
  const allowed = hostname === "portal.nexli.net" || hostname === "localhost" || /^nexli-portal[a-z0-9-]*\.vercel\.app$/.test(hostname);
  if (!allowed) return null;
  return { rpID: hostname, origin: `${proto}://${host}` };
}

export interface PasskeyRow {
  id: string;
  user_id: string;
  public_key: string;
  counter: string | number;
  transports: string[] | null;
  device_type: string | null;
  backed_up: boolean | null;
  name: string | null;
  rp_id: string;
  created_at: string;
  last_used_at: string | null;
}

export async function passkeysOf(userId: string): Promise<PasskeyRow[]> {
  await ensurePhoneAppTables();
  return rowsOf<PasskeyRow>(await db.execute(sql`SELECT * FROM app_passkeys WHERE user_id = ${userId} ORDER BY created_at`));
}

export async function removePasskey(userId: string, id: string): Promise<boolean> {
  await ensurePhoneAppTables();
  return rowsOf(await db.execute(sql`DELETE FROM app_passkeys WHERE id = ${id} AND user_id = ${userId} RETURNING id`)).length > 0;
}

async function saveChallenge(challenge: string, kind: "register" | "login", userId: string | null, rp: RelyingParty): Promise<string> {
  await ensurePhoneAppTables();
  await db.execute(sql`DELETE FROM app_webauthn_challenges WHERE created_at < NOW() - interval '15 minutes'`);
  const [row] = rowsOf<{ id: string }>(
    await db.execute(sql`INSERT INTO app_webauthn_challenges (challenge, kind, user_id, rp_id, origin) VALUES (${challenge}, ${kind}, ${userId}, ${rp.rpID}, ${rp.origin}) RETURNING id`)
  );
  return row.id;
}

/** One use: the row is deleted as it's read. */
async function takeChallenge(id: string, kind: "register" | "login", userId: string | null) {
  await ensurePhoneAppTables();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = rowsOf<{ challenge: string; user_id: string | null; rp_id: string; origin: string; fresh: boolean }>(
    await db.execute(sql`
      DELETE FROM app_webauthn_challenges WHERE id = ${id} AND kind = ${kind}
      RETURNING challenge, user_id, rp_id, origin, (created_at > NOW() - make_interval(mins => ${CHALLENGE_MINUTES})) AS fresh`)
  );
  if (!row || !row.fresh) return null;
  if (kind === "register" && row.user_id !== userId) return null;
  return { challenge: row.challenge, rp: { rpID: row.rp_id, origin: row.origin } };
}

/** Step 1 of setting up Face ID on a device (signed in). */
export async function registrationOptions(user: { id: string; email: string; name: string | null }, rp: RelyingParty) {
  const existing = (await passkeysOf(user.id)).filter((p) => p.rp_id === rp.rpID);
  const options = await generateRegistrationOptions({
    rpName: "Nexli",
    rpID: rp.rpID,
    userName: user.email,
    userDisplayName: user.name || user.email,
    userID: isoUint8Array.fromUTF8String(user.id),
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports ?? undefined })),
    authenticatorSelection: { residentKey: "required", userVerification: "required", authenticatorAttachment: "platform" },
  });
  return { options, challengeId: await saveChallenge(options.challenge, "register", user.id, rp) };
}

/** Step 2: the device's answer, checked and saved. */
export async function finishRegistration(userId: string, challengeId: string, response: RegistrationResponseJSON, name: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ch = await takeChallenge(challengeId, "register", userId);
  if (!ch) return { ok: false, error: "That took too long. Try again." };
  let v;
  try {
    v = await verifyRegistrationResponse({ response, expectedChallenge: ch.challenge, expectedOrigin: ch.rp.origin, expectedRPID: ch.rp.rpID, requireUserVerification: true });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "The device's answer didn't check out." };
  }
  if (!v.verified) return { ok: false, error: "The device's answer didn't check out." };
  const { credential, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
  const transports = credential.transports ?? response.response.transports ?? null;
  await db.execute(sql`
    INSERT INTO app_passkeys (id, user_id, public_key, counter, transports, device_type, backed_up, name, rp_id)
    VALUES (${credential.id}, ${userId}, ${isoBase64URL.fromBuffer(credential.publicKey)}, ${credential.counter}, ${transports ? JSON.stringify(transports) : null}::jsonb,
            ${credentialDeviceType}, ${credentialBackedUp}, ${name.slice(0, 60)}, ${ch.rp.rpID})
    ON CONFLICT (id) DO NOTHING`);
  return { ok: true };
}

/** Sign-in step 1 (no session): any of the device's passkeys for this site. */
export async function loginOptions(rp: RelyingParty) {
  const options = await generateAuthenticationOptions({ rpID: rp.rpID, userVerification: "required", allowCredentials: [] });
  return { options, challengeId: await saveChallenge(options.challenge, "login", null, rp) };
}

/** Sign-in step 2: the users.id the passkey belongs to, or null. */
export async function verifyLogin(responseJSON: string, challengeId: string): Promise<string | null> {
  let response: AuthenticationResponseJSON;
  try {
    response = JSON.parse(responseJSON) as AuthenticationResponseJSON;
  } catch {
    return null;
  }
  if (!response?.id || typeof response.id !== "string") return null;
  const ch = await takeChallenge(challengeId, "login", null);
  if (!ch) return null;
  const [pk] = rowsOf<PasskeyRow>(await db.execute(sql`SELECT * FROM app_passkeys WHERE id = ${response.id} LIMIT 1`));
  if (!pk || pk.rp_id !== ch.rp.rpID) return null;
  // The passkey's user handle is the users.id it was made for.
  const handle = response.response?.userHandle;
  if (handle && isoUint8Array.toUTF8String(isoBase64URL.toBuffer(handle)) !== pk.user_id) return null;
  let v;
  try {
    v = await verifyAuthenticationResponse({
      response,
      expectedChallenge: ch.challenge,
      expectedOrigin: ch.rp.origin,
      expectedRPID: ch.rp.rpID,
      credential: { id: pk.id, publicKey: isoBase64URL.toBuffer(pk.public_key), counter: Number(pk.counter), transports: pk.transports ?? undefined },
      requireUserVerification: true,
    });
  } catch (err) {
    console.error("[passkey] verify failed:", err instanceof Error ? err.message : err);
    return null;
  }
  if (!v.verified) return null;
  await db.execute(sql`UPDATE app_passkeys SET counter = ${v.authenticationInfo.newCounter}, last_used_at = NOW() WHERE id = ${pk.id}`);
  return pk.user_id;
}
