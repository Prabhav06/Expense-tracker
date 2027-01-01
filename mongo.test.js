const mongoose = require("mongoose"),
  store = require("./store");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const suite = process.env.TEST_MONGO === "1" ? describe : describe.skip;
suite("isolated Mongo database", () => {
  let instance;
  beforeAll(async () => {
    instance = await MongoMemoryServer.create();
    await store.connect(instance.getUri());
  }, 120000);
  afterAll(async () => {
    await mongoose.disconnect();
    await instance?.stop();
  });
  test("scope, recurring idempotency and budget", async () => {
    const f = { owner: "A", month: "2026-01" };
    await store.add({
      ...f,
      month: "2025-12",
      cents: 123,
      category: "Rent",
      recurring: true,
    });
    await store.add({ ...f, owner: "B", cents: 456, category: "Rent" });
    await store.setLimit(f, 100);
    expect(await store.repeat(f, "2025-12")).toBe(1);
    expect(await store.repeat(f, "2025-12")).toBe(0);
    expect(await store.report(f)).toMatchObject({ total: 123, over: true });
  });
});
