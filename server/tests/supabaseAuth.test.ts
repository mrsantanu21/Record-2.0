import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createSupabaseJwtVerifier } from '../middleware/supabaseAuth.js';

const ISSUER = 'https://pkzanbczblufdiafimia.supabase.co/auth/v1';
const AUDIENCE = 'authenticated';

async function setupVerifier() {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = 'test-es256-kid';
  publicJwk.alg = 'ES256';
  publicJwk.use = 'sig';

  const jwks = createLocalJWKSet({ keys: [publicJwk] });
  const verifier = createSupabaseJwtVerifier({
    supabaseUrl: 'https://pkzanbczblufdiafimia.supabase.co',
    issuer: ISSUER,
    audience: AUDIENCE,
    jwksGetKey: jwks,
  });

  return { privateKey, verifier };
}

async function withTestServer(
  setup: (app: express.Express) => void,
  fn: (baseUrl: string) => Promise<void>,
) {
  const app = express();
  setup(app);
  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('Supabase JWT verifier: accepts valid ES256 token and attaches verified user', async () => {
  const { privateKey, verifier } = await setupVerifier();
  const token = await new SignJWT({ role: 'authenticated', email: 'reporter@example.com' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-es256-kid' })
    .setSubject('user-uuid-1234')
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);

  await withTestServer(
    (app) => {
      app.get('/protected', verifier.requireReporterAuth, (req, res) => {
        res.json({ reporterAuth: req.reporterAuth });
      });
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/protected`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { reporterAuth: { userId: string; role: string } };
      assert.equal(body.reporterAuth.userId, 'user-uuid-1234');
      assert.equal(body.reporterAuth.role, 'authenticated');
    },
  );
});

test('Supabase JWT verifier: rejects missing, expired, tampered, wrong-issuer, and anon tokens', async () => {
  const { privateKey, verifier } = await setupVerifier();
  const otherPair = await generateKeyPair('ES256');

  const expiredToken = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-es256-kid' })
    .setSubject('user-uuid-1234')
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(Math.floor(Date.now() / 1000) - 600)
    .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
    .sign(privateKey);

  const wrongKeyToken = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-es256-kid' })
    .setSubject('user-uuid-1234')
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setExpirationTime('5m')
    .sign(otherPair.privateKey);

  const wrongIssuerToken = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-es256-kid' })
    .setSubject('user-uuid-1234')
    .setIssuer('https://evil.example.com/auth/v1')
    .setAudience(AUDIENCE)
    .setExpirationTime('5m')
    .sign(privateKey);

  const anonRoleToken = await new SignJWT({ role: 'anon' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-es256-kid' })
    .setSubject('user-uuid-1234')
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setExpirationTime('5m')
    .sign(privateKey);

  await withTestServer(
    (app) => {
      app.get('/protected', verifier.requireReporterAuth, (req, res) => {
        res.json({ ok: true, user: req.reporterAuth });
      });
      app.get('/optional', verifier.optionalReporterAuth, (req, res) => {
        res.json({ user: req.reporterAuth ?? null });
      });
    },
    async (baseUrl) => {
      // Missing token on protected -> 401
      assert.equal((await fetch(`${baseUrl}/protected`)).status, 401);
      // Missing token on optional -> 200 anonymous
      const optAnon = await fetch(`${baseUrl}/optional`);
      assert.equal(optAnon.status, 200);
      assert.equal(((await optAnon.json()) as { user: unknown }).user, null);

      for (const badToken of [
        expiredToken,
        wrongKeyToken,
        wrongIssuerToken,
        anonRoleToken,
        'not-a-jwt',
      ]) {
        const resProtected = await fetch(`${baseUrl}/protected`, {
          headers: { Authorization: `Bearer ${badToken}` },
        });
        assert.equal(resProtected.status, 401);

        // Optional auth must NEVER silently downgrade an invalid bearer token
        const resOptional = await fetch(`${baseUrl}/optional`, {
          headers: { Authorization: `Bearer ${badToken}` },
        });
        assert.equal(resOptional.status, 401);
      }
    },
  );
});

test('Supabase JWT verifier: fails closed with 503 when SUPABASE_URL is unconfigured', async () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevIssuer = process.env.SUPABASE_JWT_ISSUER;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_JWT_ISSUER;

  try {
    const unconfigured = createSupabaseJwtVerifier({ supabaseUrl: '', issuer: '' });
    await withTestServer(
      (app) => {
        app.get('/protected', unconfigured.requireReporterAuth, (_req, res) => {
          res.json({ ok: true });
        });
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/protected`, {
          headers: { Authorization: 'Bearer dummy.token.value' },
        });
        assert.equal(res.status, 503);
        const body = (await res.json()) as { code: string };
        assert.equal(body.code, 'SUPABASE_AUTH_NOT_CONFIGURED');
      },
    );
  } finally {
    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;
    if (prevIssuer !== undefined) process.env.SUPABASE_JWT_ISSUER = prevIssuer;
  }
});
