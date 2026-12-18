import crypto from 'crypto';

const VERIFICATION_KEY_API =
  'https://services.leadconnectorhq.com/marketplace/webhook/verification-key';
const KID_PATTERN = /^[A-Za-z0-9_-]{16}$/;
const publicKeysByKid = new Map<string, string>(); // keys never change, so cache them with no expiry

export interface SignatureVerificationResult {
  ok: boolean;
  reason: string | null;
}

export function clearPublicKeyCache(): void {
  publicKeysByKid.clear();
}

async function getPublicKey(
  kid: string,
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  if (publicKeysByKid.has(kid)) {
    return publicKeysByKid.get(kid)!;
  }

  const res = await fetchFn(`${VERIFICATION_KEY_API}/${kid}`, {
    headers: { Version: 'v3' },
  });
  if (res.status === 404) {
    return null; // no key has this key ID
  }
  if (!res.ok) {
    throw new Error(`verification key lookup failed: ${res.status}`);
  }

  const { algorithm, publicKey } = (await res.json()) as {
    algorithm?: string;
    publicKey?: string;
  };
  if (algorithm !== 'Ed25519') {
    throw new Error(`unsupported algorithm: ${algorithm}`);
  }
  if (!publicKey) {
    throw new Error('missing publicKey in verification key response');
  }

  publicKeysByKid.set(kid, publicKey);
  return publicKey;
}

/**
 * Verifies GHL's `X-GHL-Signature` header (Ed25519) against the raw request body
 * by fetching and caching the public key for `X-GHL-Signature-Kid`.
 */
export async function verifyGhlWebhookSignature(
  payload: string | Buffer,
  signature: string | null | undefined,
  kid: string | null | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<SignatureVerificationResult> {
  if (!signature || signature === 'N/A') {
    return { ok: false, reason: 'no signature' };
  }
  if (!kid || !KID_PATTERN.test(kid)) {
    return { ok: false, reason: 'no valid key ID' };
  }

  const publicKeyPem = await getPublicKey(kid, fetchFn);
  if (!publicKeyPem) {
    return { ok: false, reason: 'unknown key ID' };
  }

  const payloadBuffer = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  try {
    const ok = crypto.verify(null, payloadBuffer, publicKeyPem, Buffer.from(signature, 'base64'));
    return ok ? { ok: true, reason: null } : { ok: false, reason: 'verify failed' };
  } catch {
    return { ok: false, reason: 'verify failed' };
  }
}
