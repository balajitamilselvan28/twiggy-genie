import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { parseCorsOrigins } from '@twiggy/shared';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { InMemoryDataStore } from '../store/memory-store.js';

function createTestApp(overrides: Partial<ReturnType<typeof loadConfig>> = {}) {
  return createApp(
    {
      ...loadConfig(),
      nodeEnv: 'test',
      jwtSecret: 'security-test-jwt-secret-at-least-32-bytes',
      corsOrigins: ['http://localhost:3000', 'https://frontend.example'],
      authRateLimitWindowMs: 60_000,
      authRateLimitMax: 10,
      evalTokenRateLimitMax: 10,
      enableInMemoryFallback: true,
      ...overrides,
    },
    new InMemoryDataStore(),
  ).app;
}

describe('API security hardening', () => {
  it('allows configured origins, rejects unconfigured browser origins, and permits origin-less clients', async () => {
    const app = createTestApp();
    const allowedOrigin = 'https://frontend.example';

    const allowed = await request(app).get('/health').set('Origin', allowedOrigin).expect(200);
    expect(allowed.headers['access-control-allow-origin']).toBe(allowedOrigin);

    const rejected = await request(app)
      .get('/health')
      .set('Origin', 'https://attacker.example')
      .expect(403);
    expect(rejected.body.error.code).toBe('CORS_ORIGIN_DENIED');

    const noOrigin = await request(app).get('/health').expect(200);
    expect(noOrigin.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects wildcard and missing production CORS allowlists', () => {
    expect(() => parseCorsOrigins('*', 'production')).toThrow(/wildcard/);
    expect(() => parseCorsOrigins(undefined, 'production')).toThrow(/CORS_ORIGINS/);
    expect(parseCorsOrigins(undefined, 'development')).toEqual([
      'http://localhost:3000',
      'http://127.0.0.1:3000',
    ]);
  });

  it('trusts only the configured Render proxy hop in production', () => {
    const app = createTestApp({
      nodeEnv: 'production',
      corsOrigins: ['https://frontend.example'],
    });
    expect(app.get('trust proxy')).toBe(1);
  });

  it('rate limits public signup, login, and evaluation-token endpoints with HTTP 429', async () => {
    const authApp = createTestApp({ authRateLimitMax: 2 });
    const invalidSignup = { name: '', email: 'person@example.com', password: 'password-too-short' };
    await request(authApp).post('/api/auth/signup').send(invalidSignup).expect(400);
    await request(authApp).post('/api/auth/login').send({
      email: 'person@example.com',
      password: 'wrong-password',
    }).expect(401);
    const limitedLogin = await request(authApp)
      .post('/api/auth/login')
      .send({ email: 'person@example.com', password: 'wrong-password' })
      .expect(429);
    expect(limitedLogin.body.error.code).toBe('RATE_LIMITED');

    const signupApp = createTestApp({ authRateLimitMax: 1 });
    await request(signupApp).post('/api/auth/signup').send(invalidSignup).expect(400);
    await request(signupApp).post('/api/auth/signup').send(invalidSignup).expect(429);

    const evalApp = createTestApp({ evalTokenRateLimitMax: 1 });
    const profile = { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 };
    await request(evalApp).post('/api/eval/token').send(profile).expect(201);
    const limitedEval = await request(evalApp)
      .post('/api/eval/token')
      .send(profile)
      .expect(429);
    expect(limitedEval.body.error.code).toBe('RATE_LIMITED');
  });

  it('does not apply the public-auth limiter to normal authenticated commerce requests', async () => {
    const app = createTestApp({ authRateLimitMax: 1 });
    const { body: { token } } = await request(app)
      .post('/api/eval/token')
      .send({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 })
      .expect(201);
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'person@example.com', password: 'wrong-password' })
      .expect(401);

    for (let i = 0; i < 3; i++) {
      await request(app).get('/api/cart').set('Authorization', `Bearer ${token}`).expect(200);
    }
  });

  it('hardens POST /api/eval/token input validation, isolation, and bounded token TTL', async () => {
    const app = createTestApp();

    await request(app)
      .post('/api/eval/token')
      .send({ diet: 'veg', allergens: [], city: 'Bengaluru\nInject', budget: 500 })
      .expect(400);

    await request(app)
      .post('/api/eval/token')
      .send({ diet: 'veg', allergens: ['peanut\r\n'], city: 'Bengaluru', budget: 500 })
      .expect(400);

    const issued = await request(app)
      .post('/api/eval/token')
      .send({
        userId: 'admin_override',
        isEvalUser: false,
        diet: 'veg',
        allergens: ['peanuts'],
        city: 'Chennai',
        budget: 500,
      })
      .expect(201);

    expect(Object.keys(issued.body)).toEqual(['token']);
    const [, payloadB64] = (issued.body.token as string).split('.');
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub: string;
      isEvalUser: boolean;
      iat: number;
      exp: number;
    };
    expect(payload.sub).not.toBe('admin_override');
    expect(payload.isEvalUser).toBe(true);
    expect(payload.exp - payload.iat).toBe(7200);
  });
});
