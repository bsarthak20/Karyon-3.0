import { describe, expect, test } from '@jest/globals';
import request from 'supertest';
import app from '../app.js';
import { sprintCreateSchema, sprintUpdateSchema, taskCreateSchema, taskListQuerySchema, taskUpdateSchema } from '../validators/domain.js';
import { isAllowedFrontendOrigin } from '../utils/origins.js';

describe('Karyon HTTP API', () => {
  test('health endpoint reports readiness without exposing configuration', async () => {
    const response = await request(app).get('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      data: { status: 'ok', database: 'disconnected' }
    });
    expect(JSON.stringify(response.body)).not.toMatch(/secret|mongodb/i);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  test('protected workspace rejects unauthenticated callers', async () => {
    const response = await request(app).get('/api/v1/workspace');
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: 'UNAUTHENTICATED' }
    });
    expect(response.body.error).not.toHaveProperty('stack');
  });

  test('global search is mounted behind authentication', async () => {
    const response = await request(app).get('/api/v1/search?q=roadmap');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  test('registration requires a valid CSRF token before validating user input', async () => {
    const agent = request.agent(app);
    const csrf = await agent.get('/api/v1/auth/csrf').expect(200);
    const response = await agent
      .post('/api/v1/auth/register')
      .set('Origin', 'http://localhost:5001')
      .set('X-CSRF-Token', csrf.body.data.token)
      .send({ name: '', email: 'not-an-email', password: 'short', organization: '' })
      .expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details.length).toBeGreaterThan(0);
  });

  test.each(['http://localhost:5173', 'http://127.0.0.1:5173'])(
    'accepts local Vite origin %s with a valid double-submit token',
    async origin => {
      const agent = request.agent(app);
      const csrf = await agent.get('/api/v1/auth/csrf').expect(200);
      expect(csrf.headers['set-cookie']).toEqual(
        expect.arrayContaining([expect.stringMatching(/^karyon_csrf=/)])
      );
      await agent
        .post('/api/v1/auth/register')
        .set('Origin', origin)
        .set('X-CSRF-Token', csrf.body.data.token)
        .send({ name: '', email: 'not-an-email', password: 'short', organization: '' })
        .expect(400)
        .expect(response => expect(response.body.error.code).toBe('VALIDATION_ERROR'));
    }
  );

  test('does not allow local Vite origins in production', () => {
    const productionConfig = { FRONTEND_ORIGIN: 'https://app.example.test', NODE_ENV: 'production' };
    expect(isAllowedFrontendOrigin('http://localhost:5173', productionConfig)).toBe(false);
    expect(isAllowedFrontendOrigin('https://app.example.test', productionConfig)).toBe(true);
  });

  test('state-changing requests reject a cross-origin caller', async () => {
    const agent = request.agent(app);
    const csrf = await agent.get('/api/v1/auth/csrf').expect(200);
    const response = await agent
      .post('/api/v1/auth/register')
      .set('Origin', 'https://attacker.invalid')
      .set('X-CSRF-Token', csrf.body.data.token)
      .send({})
      .expect(403);
    expect(response.body.error.code).toBe('CORS_REJECTED');
  });

  test('registration rejects requests missing the double-submit CSRF token', async () => {
    const response = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', 'http://localhost:5001')
      .send({});
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('CSRF_REJECTED');
  });

  test('serves the React frontend from the API origin', async () => {
    await request(app).get('/').expect(200).expect(/Kāryon/);
    await request(app).get('/dashboard').expect(200).expect(/<div id="root"><\/div>/);
    await request(app).get('/dashboard/projects').expect(200).expect(/<div id="root"><\/div>/);
  });

  test('does not expose local environment files over HTTP', async () => {
    await request(app).get('/.env').expect(404);
    await request(app).get('/backend/.env').expect(404);
  });

  test('task filters reject invalid enums and pagination values', () => {
    expect(taskListQuerySchema.safeParse({ status: 'not-a-status' }).success).toBe(false);
    expect(taskListQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(taskListQuerySchema.safeParse({ status: 'In Progress', page: '2', limit: '25' }).data).toMatchObject({
      status: 'In Progress', page: 2, limit: 25
    });
  });

  test('task creation accepts an omitted or empty assignee but rejects null', () => {
    expect(taskCreateSchema.safeParse({ title: 'Unassigned task' }).data).toMatchObject({ assigneeId: '' });
    expect(taskCreateSchema.safeParse({ title: 'Unassigned task', assigneeId: '' }).success).toBe(true);
    expect(taskCreateSchema.safeParse({ title: 'Invalid assignee', assigneeId: null }).success).toBe(false);
  });

  test('task and sprint validators reject invalid dates and empty updates', () => {
    expect(taskCreateSchema.safeParse({ title: '  ', deadline: '2026-02-31' }).success).toBe(false);
    expect(taskUpdateSchema.safeParse({}).success).toBe(false);
    expect(sprintCreateSchema.safeParse({
      name: 'Sprint',
      startDate: '2026-11-02',
      endDate: '2026-10-28'
    }).success).toBe(false);
    expect(sprintUpdateSchema.safeParse({}).success).toBe(false);
  });
});
