import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import request from 'supertest';
import { AppModule } from '../src/app.module';

// Needs a real PostgreSQL: mocks hide both leaked connections and the shape of raw query results.
// CI sets DB_HOST. Locally: docker compose up -d postgres && DB_HOST=localhost bun run test:e2e
const describeWithDatabase = process.env.DB_HOST ? describe : describe.skip;

describeWithDatabase('Products API (e2e, real PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let tenantId: string;

  // The timeout turns a request that waits for a free connection into a failed test.
  const send = (method: 'get' | 'post' | 'patch' | 'delete', path: string) =>
    request(app.getHttpServer())
      [method](path)
      .set('X-Tenant-ID', tenantId)
      .timeout(2000);

  beforeAll(async () => {
    // TypeORM logs every query outside production.
    jest.spyOn(console, 'log').mockImplementation();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    const tenant = await request(app.getHttpServer())
      .post('/tenants')
      .send({ name: `e2e ${Date.now()}` })
      .expect(201);
    tenantId = tenant.body.id;
  });

  afterAll(async () => {
    try {
      await send('delete', `/tenants/${tenantId}`).expect(204);
    } finally {
      await app.close();
    }
  });

  it('PATCH /products/:id returns the updated product', async () => {
    const created = await send('post', '/products')
      .send({ name: 'Widget', price: 9.99 })
      .expect(201);

    const updated = await send('patch', `/products/${created.body.id}`)
      .send({ name: 'Gadget' })
      .expect(200);

    expect(updated.body).toMatchObject({ id: created.body.id, name: 'Gadget' });
  });

  it('keeps answering after more requests than the pool has connections', async () => {
    for (let i = 0; i < 15; i++) {
      await send('get', '/products').expect(200);
    }
  });
});
