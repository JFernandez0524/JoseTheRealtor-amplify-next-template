import crypto from 'crypto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  clearPublicKeyCache,
  verifyGhlWebhookSignature,
} from '@/app/utils/ghlWebhookSignature';

const VALID_KID = 'AbCdEfGh12345678';

function generateEd25519KeyPair() {
  return crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

describe('GHL webhook signature verification (kid lookup + cache)', () => {
  beforeEach(() => {
    clearPublicKeyCache();
  });

  it('fetches public key by kid, verifies Ed25519 signature, and caches key across calls', async () => {
    const { publicKey, privateKey } = generateEd25519KeyPair();
    const payload = Buffer.from(JSON.stringify({ type: 'INSTALL', appId: 'app-123' }), 'utf8');
    const signature = crypto.sign(null, payload, privateKey).toString('base64');

    const mockFetch = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ algorithm: 'Ed25519', publicKey }),
    });

    const first = await verifyGhlWebhookSignature(
      payload,
      signature,
      VALID_KID,
      mockFetch as unknown as typeof fetch,
    );
    const second = await verifyGhlWebhookSignature(
      payload,
      signature,
      VALID_KID,
      mockFetch as unknown as typeof fetch,
    );

    expect(first).toEqual({ ok: true, reason: null });
    expect(second).toEqual({ ok: true, reason: null });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      `https://services.leadconnectorhq.com/marketplace/webhook/verification-key/${VALID_KID}`,
      { headers: { Version: 'v3' } },
    );
  });

  it('rejects missing or N/A signatures', async () => {
    const mockFetch = vi.fn();
    expect(
      await verifyGhlWebhookSignature('{}', null, VALID_KID, mockFetch as unknown as typeof fetch),
    ).toEqual({ ok: false, reason: 'no signature' });
    expect(
      await verifyGhlWebhookSignature('{}', 'N/A', VALID_KID, mockFetch as unknown as typeof fetch),
    ).toEqual({ ok: false, reason: 'no signature' });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('rejects missing or invalid kid formats without calling fetch', async () => {
    const mockFetch = vi.fn();
    expect(
      await verifyGhlWebhookSignature('{}', 'sig', null, mockFetch as unknown as typeof fetch),
    ).toEqual({ ok: false, reason: 'no valid key ID' });
    expect(
      await verifyGhlWebhookSignature('{}', 'sig', '../bad', mockFetch as unknown as typeof fetch),
    ).toEqual({ ok: false, reason: 'no valid key ID' });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('returns unknown key ID when verification key API returns 404', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      status: 404,
      ok: false,
    });

    const result = await verifyGhlWebhookSignature(
      '{}',
      'sig',
      VALID_KID,
      mockFetch as unknown as typeof fetch,
    );
    expect(result).toEqual({ ok: false, reason: 'unknown key ID' });
  });

  it('rejects tampered payloads and invalid signatures', async () => {
    const { publicKey, privateKey } = generateEd25519KeyPair();
    const payload = JSON.stringify({ type: 'INSTALL', appId: 'app-123' });
    const signature = crypto
      .sign(null, Buffer.from(payload, 'utf8'), privateKey)
      .toString('base64');

    const mockFetch = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ algorithm: 'Ed25519', publicKey }),
    });

    expect(
      await verifyGhlWebhookSignature(
        '{"type":"INSTALL","appId":"tampered"}',
        signature,
        VALID_KID,
        mockFetch as unknown as typeof fetch,
      ),
    ).toEqual({ ok: false, reason: 'verify failed' });

    expect(
      await verifyGhlWebhookSignature(
        payload,
        'invalid-sig',
        VALID_KID,
        mockFetch as unknown as typeof fetch,
      ),
    ).toEqual({ ok: false, reason: 'verify failed' });
  });

  it('throws when verification key API fails or returns unsupported algorithm', async () => {
    const failFetch = vi.fn().mockResolvedValue({ status: 500, ok: false });
    await expect(
      verifyGhlWebhookSignature('{}', 'sig', VALID_KID, failFetch as unknown as typeof fetch),
    ).rejects.toThrow('verification key lookup failed: 500');

    const badAlgFetch = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ algorithm: 'RSA', publicKey: 'pem' }),
    });
    await expect(
      verifyGhlWebhookSignature('{}', 'sig', VALID_KID, badAlgFetch as unknown as typeof fetch),
    ).rejects.toThrow('unsupported algorithm: RSA');
  });
});
