const request = require("supertest"),
  create = require("./app");
const users = new Map(),
  cache = new Map();
const db = {
  register: async (email, hash) => {
    const user = { _id: String(users.size + 1), hash };
    users.set(email, user);
    return user;
  },
  find: (email) => users.get(email),
  add: jest.fn((x) => x),
  list: jest.fn(() => [{ category: "Bus", cents: 123 }]),
  remove: jest.fn(() => 0),
  report: jest.fn(() => ({ total: 123 })),
  repeat: jest.fn(() => 1),
};
const api = request(
  create(db, "x".repeat(32), {
    isReady: true,
    get: (k) => cache.get(k),
    set: (k, v) => cache.set(k, v),
  }),
);
let auth;
const credentials = { email: "a@example.org", password: "test-only-1234" };
beforeAll(async () => {
  auth =
    "Bearer " +
    (await api.post("/api/register").send(credentials).expect(200)).body.token;
});
const path = "/api/2026-01/";
test("hash and verify passwords", async () => {
  expect(users.get(credentials.email).hash).not.toContain(credentials.password);
  await api.post("/api/login").send(credentials).expect(200);
  await api
    .post("/api/login")
    .send({ ...credentials, password: "incorrect-password" })
    .expect(401);
});
test("require valid token and month", async () => {
  await api.get(path + "report").expect(401);
  await api.get("/api/2026-13/report").set("Authorization", auth).expect(400);
});
test("reject invalid amounts and unsafe CSV cells", async () => {
  for (const row of [
    { cents: 1.5, category: "Train" },
    { cents: 1, category: "=SUM(A1)" },
  ])
    await api
      .post(path + "entries")
      .set("Authorization", auth)
      .send(row)
      .expect(400);
});
test("scope writes to authenticated owner and refresh cache", async () => {
  for (let i = 1; i <= 2; i++) {
    await api
      .post(path + "entries")
      .set("Authorization", auth)
      .send({ owner: "2", category: "Train", cents: 123 })
      .expect(200);
    expect(db.add).toHaveBeenCalledWith(
      expect.objectContaining({ owner: "1" }),
    );
    for (let j = 0; j < 2; j++)
      await api
        .get(path + "report")
        .set("Authorization", auth)
        .expect(200);
    expect(db.report).toHaveBeenCalledTimes(i);
  }
});
test("scope deletion and hide missing records", async () => {
  const id = "0".repeat(24);
  await api
    .delete(path + "entries/" + id)
    .set("Authorization", auth)
    .expect(404);
  expect(db.remove).toHaveBeenCalledWith("1", "2026-01", id);
});
test("roll January back to December", async () => {
  await api
    .post(path + "repeat")
    .set("Authorization", auth)
    .expect(200);
  expect(db.repeat).toHaveBeenCalledWith(
    { owner: "1", month: "2026-01" },
    "2025-12",
  );
});
test("validate pages and export rupees", async () => {
  await api
    .get(path + "entries?page=0")
    .set("Authorization", auth)
    .expect(400);
  await api
    .get(path + "export")
    .set("Authorization", auth)
    .expect(200, /Bus,1.23/);
});
