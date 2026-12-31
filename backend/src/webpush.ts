import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign, type JsonWebKey } from "node:crypto";

/**
 * Web Push ohne Zusatzpaket: Verschlüsselung nach RFC 8291 (aes128gcm) und Absenderkennung nach RFC 8292 (VAPID).
 * Der Push-Dienst (Google, Apple, Mozilla, Microsoft) sieht nur, dass etwas ankommt, nicht den Inhalt.
 */
export interface VapidKeys {
  publicKey: string;
  privateJwk: JsonWebKey;
}
export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const b64 = (data: Buffer | string) => Buffer.from(data).toString("base64url");
const raw = (text: string) => Buffer.from(text, "base64url");

export function createVapidKeys(): VapidKeys {
  const jwk = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" });
  return { publicKey: b64(Buffer.concat([Buffer.from([4]), raw(jwk.x!), raw(jwk.y!)])), privateJwk: jwk };
}

/** Nur bekannte Push-Dienste: Die Adresse kommt vom Gerät, der Server ruft sie auf (sonst ließen sich interne Dienste ansprechen). */
export function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && !u.username && /^(fcm\.googleapis\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*notify\.windows\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
}

export const validKeys = (t: Pick<PushTarget, "p256dh" | "auth">) => raw(t.p256dh).length === 65 && raw(t.p256dh)[0] === 4 && raw(t.auth).length === 16;

/** `fixed`: Schlüssel und Salz für den Test mit den Werten aus dem RFC. */
export function encryptPush(target: Pick<PushTarget, "p256dh" | "auth">, plaintext: string, fixed?: { privateKey: string; salt: string }): Buffer {
  const theirs = raw(target.p256dh);
  const own = createECDH("prime256v1");
  if (fixed) own.setPrivateKey(raw(fixed.privateKey));
  else own.generateKeys();
  const ours = own.getPublicKey();
  const salt = fixed ? raw(fixed.salt) : randomBytes(16);
  const derive = (ikm: Buffer, s: Buffer, info: Buffer, length: number) => Buffer.from(hkdfSync("sha256", ikm, s, info, length));
  const ikm = derive(own.computeSecret(theirs), raw(target.auth), Buffer.concat([Buffer.from("WebPush: info\0"), theirs, ours]), 32);
  const key = derive(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = derive(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  // 0x02 schließt den letzten (hier einzigen) Abschnitt ab.
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  return Buffer.concat([salt, size, Buffer.from([ours.length]), ours, body]);
}

export function vapidHeader(endpoint: string, keys: VapidKeys, subject: string, now: number): string {
  const head = b64(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }));
  const signature = sign("sha256", Buffer.from(`${head}.${claims}`), { key: createPrivateKey({ key: keys.privateJwk, format: "jwk" }), dsaEncoding: "ieee-p1363" });
  return `vapid t=${head}.${claims}.${b64(signature)}, k=${keys.publicKey}`;
}

export type PushResult = "sent" | "gone" | "failed";
export type PushSender = (target: PushTarget, payload: string, opts: { ttl: number; urgent: boolean }) => Promise<PushResult>;

export function createPushSender(keys: VapidKeys, subject: string): PushSender {
  return async (target, payload, { ttl, urgent }) => {
    try {
      const res = await fetch(target.endpoint, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: {
          authorization: vapidHeader(target.endpoint, keys, subject, Date.now()),
          "content-encoding": "aes128gcm",
          "content-type": "application/octet-stream",
          ttl: String(ttl),
          urgency: urgent ? "high" : "normal",
        },
        body: new Uint8Array(encryptPush(target, payload)),
      });
      if (res.ok) return "sent";
      if (res.status === 404 || res.status === 410) return "gone";
      console.error(`Push abgelehnt: ${new URL(target.endpoint).hostname} ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
      return "failed";
    } catch (err) {
      console.error("Push nicht gesendet:", err instanceof Error ? err.message : err);
      return "failed";
    }
  };
}
