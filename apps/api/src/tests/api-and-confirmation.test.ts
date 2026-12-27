import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { InMemoryDataStore } from '../store/memory-store.js';

function makeTestEnv(overrides: Partial<ReturnType<typeof loadConfig>> = {}) {
  const config = {
    ...loadConfig(),
    nodeEnv: 'test',
    jwtSecret: 'test-jwt-secret-key-at-least-32-bytes-long',
    genieProvider: 'local-planner',
    confirmationTtlSeconds: 60,
    highValueThresholdPaise: 200000,
    orderStageSeconds: 1,
    enableInMemoryFallback: true,
    ...overrides,
  };
  const store = new InMemoryDataStore();
  const built = createApp(config, store);
  return { app: built.app, store, config };
}

describe('Auth, Eval Token, Commerce API, Isolation, Confirmation & Lifecycle', () => {
  let app: ReturnType<typeof makeTestEnv>['app'];
  let store: InMemoryDataStore;

  beforeEach(() => {
    const env = makeTestEnv();
    app = env.app;
    store = env.store;
  });

  it('POST /api/eval/token creates fresh isolated user returning exact { token }', async () => {
    const res1 = await request(app)
      .post('/api/eval/token')
      .send({ diet: 'veg', allergens: ['peanuts'], city: 'Chennai', budget: 500 })
      .expect(201);

    expect(Object.keys(res1.body)).toEqual(['token']);
    expect(typeof res1.body.token).toBe('string');

    const res2 = await request(app)
      .post('/api/eval/token')
      .send({ diet: 'jain', allergens: [], city: 'Mumbai', budget: 400 })
      .expect(201);

    const me1 = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${res1.body.token}`).expect(200);
    const me2 = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${res2.body.token}`).expect(200);
    expect(me1.body.user.id).not.toBe(me2.body.user.id);
    expect(me1.body.user.profile.allergens).toEqual(['peanut']);
    expect(me1.body.user.profile.city).toBe('Chennai');
    expect(me2.body.user.profile.diet).toBe('jain');
  });

  it('supports signup, login, profile updates, and ignores untrusted userId in body', async () => {
    const signup = await request(app)
      .post('/api/auth/signup')
      .send({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'StrongPassword123',
        city: 'Bengaluru',
        diet: 'veg',
        allergens: ['peanut'],
        budget: 450,
      })
      .expect(201);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'alice@example.com', password: 'StrongPassword123' })
      .expect(200);

    expect(login.body.user.id).toBe(signup.body.user.id);

    const updated = await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ userId: 'evil_user_id', city: 'Pune', budget: 800, allergens: ['shellfish', 'peanuts'] })
      .expect(200);

    expect(updated.body.user.id).toBe(signup.body.user.id);
    expect(updated.body.user.profile.city).toBe('Pune');
    expect(updated.body.user.profile.allergens).toEqual(['peanut', 'shellfish']);
  });

  it('blocks closed restaurants, diet violations, allergens, and unknown allergen info', async () => {
    const { body: { token } } = await request(app)
      .post('/api/eval/token')
      .send({ diet: 'veg', allergens: ['shellfish', 'peanut'], city: 'Bengaluru', budget: 500 });

    // Closed restaurant R013 (closed check runs before diet/allergens)
    const r013Menu = await request(app).get('/api/restaurants/R013/menu').expect(200);
    const closedDish = r013Menu.body.dishes[0];
    expect(closedDish).toBeDefined();
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ dishId: closedDish.id, quantity: 1 })
      .expect(409);

    // Nonveg dish D0002 (Chettinad Chicken in R001) for veg user
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ dishId: 'D0002', quantity: 1 })
      .expect(422);

    // Unknown allergen metadata MUST block users with allergies
    store.__setDishAllergensKnownForTest('D0001', false);
    const unknownRes = await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ dishId: 'D0001', quantity: 1 })
      .expect(422);
    expect(unknownRes.body.error.code).toBe('ALLERGEN_INFO_UNKNOWN');
  });

  it('enforces two-step confirmation, cart-change invalidation, replay, cross-user, expiry, price change & concurrency', async () => {
    const { body: { token: tokenA } } = await request(app)
      .post('/api/eval/token')
      .send({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const { body: { token: tokenB } } = await request(app)
      .post('/api/eval/token')
      .send({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });

    // Cannot place order without confirmationId
    await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(400);

    // Add D0001 (Mysore Masala Dosa, veg, R001 open)
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ dishId: 'D0001', quantity: 1 })
      .expect(201);

    // Preview #1
    const prev1 = await request(app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(200);
    const cnf1 = prev1.body.preview.confirmationId;

    // Cross-user confirmation MUST fail
    await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ confirmationId: cnf1 })
      .expect(403);
    await request(app)
      .post(`/api/orders/confirmations/${cnf1}/approve`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ step: 'standard' })
      .expect(403);

    const approved1 = await request(app)
      .post(`/api/orders/confirmations/${cnf1}/approve`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ step: 'standard' })
      .expect(200);
    expect(approved1.body.approval.status).toBe('APPROVED');
    expect(approved1.body.approval.approvedTotalPaise).toBe(prev1.body.preview.cart.totalPaise);
    await request(app)
      .post(`/api/orders/confirmations/${cnf1}/approve`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ step: 'standard' })
      .expect(409);

    // Mutating cart invalidates an approved confirmation too.
    await request(app)
      .patch('/api/cart/items/D0001')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ quantity: 2 })
      .expect(200);

    const invalidated = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ confirmationId: cnf1 })
      .expect(409);
    expect(invalidated.body.error.code).toBe('CONFIRMATION_INVALIDATED');

    // Preview #2 then mutate price server-side -> PRICE_CHANGED
    const prev2 = await request(app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(200);
    const cnf2 = prev2.body.preview.confirmationId;
    await request(app)
      .post(`/api/orders/confirmations/${cnf2}/approve`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ step: 'standard' })
      .expect(200);
    store.__setDishPriceForTest('D0001', 39900);
    const priceDrift = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ confirmationId: cnf2 })
      .expect(409);
    expect(priceDrift.body.error.code).toBe('PRICE_CHANGED');

    // Preview #3 -> concurrent duplicate order placement -> EXACTLY ONE succeeds
    const prev3 = await request(app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(200);
    const cnf3 = prev3.body.preview.confirmationId;
    await request(app)
      .post(`/api/orders/confirmations/${cnf3}/approve`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ step: 'standard' })
      .expect(200);

    const [p1, p2] = await Promise.all([
      request(app).post('/api/orders').set('Authorization', `Bearer ${tokenA}`).send({ confirmationId: cnf3 }),
      request(app).post('/api/orders').set('Authorization', `Bearer ${tokenA}`).send({ confirmationId: cnf3 }),
    ]);
    const statuses = [p1.status, p2.status].sort();
    expect(statuses).toEqual([201, 409]);

    // Replay MUST fail
    const replay = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ confirmationId: cnf3 })
      .expect(409);
    expect(replay.body.error.code).toBe('CONFIRMATION_ALREADY_USED');

    const orderId = (p1.status === 201 ? p1.body.order.id : p2.body.order.id) as string;

    // User B cannot view or cancel User A's order
    await request(app).get(`/api/orders/${orderId}`).set('Authorization', `Bearer ${tokenB}`).expect(404);
    await request(app).post(`/api/orders/${orderId}/cancel`).set('Authorization', `Bearer ${tokenB}`).expect(404);

    // User A can cancel eligible PLACED order
    const cancelled = await request(app)
      .post(`/api/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ reason: 'Changed mind' })
      .expect(200);
    expect(cancelled.body.order.status).toBe('CANCELLED');
  });

  it('requires explicit renewed approval for orders exceeding ₹2,000', async () => {
    const { body: { token } } = await request(app)
      .post('/api/eval/token')
      .send({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 400 });

    // 10 x D0001 (₹343) = ₹3,430+ (> ₹2,000)
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ dishId: 'D0001', quantity: 10 })
      .expect(201);

    const prev = await request(app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(200);
    expect(prev.body.preview.requiresHighValueApproval).toBe(true);

    // A tool argument cannot substitute for authenticated user approval.
    const blocked = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId: prev.body.preview.confirmationId, highValueConfirmed: true })
      .expect(409);
    expect(blocked.body.error.code).toBe('CONFIRMATION_APPROVAL_REQUIRED');

    await request(app)
      .post(`/api/orders/confirmations/${prev.body.preview.confirmationId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ step: 'standard' })
      .expect(200);

    const missingRenewedApproval = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId: prev.body.preview.confirmationId, highValueConfirmed: true })
      .expect(422);
    expect(missingRenewedApproval.body.error.code).toBe('HIGH_VALUE_APPROVAL_REQUIRED');

    const renewedApproval = await request(app)
      .post(`/api/orders/confirmations/${prev.body.preview.confirmationId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ step: 'high_value' })
      .expect(200);
    expect(renewedApproval.body.approval.status).toBe('HIGH_VALUE_APPROVED');
    expect(renewedApproval.body.approval.highValueApprovedTotalPaise).toBe(
      prev.body.preview.cart.totalPaise,
    );
    await request(app)
      .post(`/api/orders/confirmations/${prev.body.preview.confirmationId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ step: 'high_value' })
      .expect(409);

    const placed = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId: prev.body.preview.confirmationId })
      .expect(201);
    expect(placed.body.order.status).toBe('PLACED');
  });

  it('rejects a high-value amount changed after renewed approval', async () => {
    const { body: { token } } = await request(app)
      .post('/api/eval/token')
      .send({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 400 });
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ dishId: 'D0001', quantity: 10 })
      .expect(201);

    const preview = await request(app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(200);
    const confirmationId = preview.body.preview.confirmationId as string;
    for (const step of ['standard', 'high_value']) {
      await request(app)
        .post(`/api/orders/confirmations/${confirmationId}/approve`)
        .set('Authorization', `Bearer ${token}`)
        .send({ step })
        .expect(200);
    }

    store.__setDishPriceForTest('D0001', 39900);
    const changedAmount = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId })
      .expect(409);
    expect(changedAmount.body.error.code).toBe('PRICE_CHANGED');
  });

  it('allows only one concurrent cancellation and rejects terminal lifecycle states', async () => {
    const env = makeTestEnv({ orderStageSeconds: 3600 });
    const { body: { token } } = await request(env.app)
      .post('/api/eval/token')
      .send({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    await request(env.app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ dishId: 'D0001', quantity: 1 })
      .expect(201);
    const preview = await request(env.app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(200);
    const confirmationId = preview.body.preview.confirmationId as string;
    await request(env.app)
      .post(`/api/orders/confirmations/${confirmationId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ step: 'standard' })
      .expect(200);
    const placed = await request(env.app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId })
      .expect(201);
    const orderId = placed.body.order.id as string;

    const cancellations = await Promise.all([
      request(env.app).post(`/api/orders/${orderId}/cancel`).set('Authorization', `Bearer ${token}`),
      request(env.app).post(`/api/orders/${orderId}/cancel`).set('Authorization', `Bearer ${token}`),
    ]);
    expect(cancellations.map((response) => response.status).sort()).toEqual([200, 409]);
    const cancelled = await request(env.app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(cancelled.body.order.status).toBe('CANCELLED');
    expect(cancelled.body.order.statusHistory.filter((entry: { status: string }) => entry.status === 'CANCELLED')).toHaveLength(1);

    await request(env.app)
      .post(`/api/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);

    const { body: { token: deliveredUserToken } } = await request(env.app)
      .post('/api/eval/token')
      .send({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    await request(env.app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${deliveredUserToken}`)
      .send({ dishId: 'D0001', quantity: 1 })
      .expect(201);
    const deliveredPreview = await request(env.app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${deliveredUserToken}`)
      .send({})
      .expect(200);
    const deliveredConfirmationId = deliveredPreview.body.preview.confirmationId as string;
    await request(env.app)
      .post(`/api/orders/confirmations/${deliveredConfirmationId}/approve`)
      .set('Authorization', `Bearer ${deliveredUserToken}`)
      .send({ step: 'standard' })
      .expect(200);
    const deliveredPlaced = await request(env.app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${deliveredUserToken}`)
      .send({ confirmationId: deliveredConfirmationId })
      .expect(201);
    await env.store.appendOrderStatuses(deliveredPlaced.body.order.id, [
      { status: 'ACCEPTED', occurredAt: new Date(), note: 'accepted' },
      { status: 'PREPARING', occurredAt: new Date(), note: 'preparing' },
      { status: 'OUT_FOR_DELIVERY', occurredAt: new Date(), note: 'out for delivery' },
      { status: 'DELIVERED', occurredAt: new Date(), note: 'delivered' },
    ]);
    const ineligible = await request(env.app)
      .post(`/api/orders/${deliveredPlaced.body.order.id}/cancel`)
      .set('Authorization', `Bearer ${deliveredUserToken}`)
      .expect(409);
    expect(ineligible.body.error.code).toBe('ORDER_NOT_CANCELLABLE');
  });

  it('rejects expired confirmation IDs', async () => {
    const shortEnv = makeTestEnv({ confirmationTtlSeconds: 1 });
    const { body: { token } } = await request(shortEnv.app)
      .post('/api/eval/token')
      .send({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });

    await request(shortEnv.app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ dishId: 'D0001', quantity: 1 })
      .expect(201);

    const prev = await request(shortEnv.app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(200);

    const missingApproval = await request(shortEnv.app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId: prev.body.preview.confirmationId })
      .expect(409);
    expect(missingApproval.body.error.code).toBe('CONFIRMATION_APPROVAL_REQUIRED');

    await new Promise((r) => setTimeout(r, 1150));

    const expiredApproval = await request(shortEnv.app)
      .post(`/api/orders/confirmations/${prev.body.preview.confirmationId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ step: 'standard' })
      .expect(409);
    expect(expiredApproval.body.error.code).toBe('CONFIRMATION_EXPIRED');

    const expired = await request(shortEnv.app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId: prev.body.preview.confirmationId })
      .expect(409);
    expect(expired.body.error.code).toBe('CONFIRMATION_EXPIRED');
  });
});
