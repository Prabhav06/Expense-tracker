const express = require("express"),
  jwt = require("jsonwebtoken"),
  crypto = require("node:crypto");
const derive = require("node:util").promisify(crypto.scrypt);
const { rateLimit } = require("express-rate-limit");
function createApp(store, secret, cache) {
  if (!secret || secret.length < 32)
    throw Error("JWT_SECRET requires 32+ characters");
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "8kb" }));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.post(
    ["/api/register", "/api/login"],
    rateLimit({ windowMs: 60000, limit: 20 }),
    async (req, res) => {
      const { email, password } = req.body || {};
      if (
        typeof email !== "string" ||
        email.length > 254 ||
        !/^\S+@\S+\.\S+$/.test(email) ||
        typeof password !== "string" ||
        password.length < 10 ||
        password.length > 128
      )
        return res.sendStatus(400);
      const key = email.toLowerCase(),
        signup = req.path === "/api/register";
      let user = signup ? null : await store.find(key);
      const salt =
        user?.hash.split(":")[0] || crypto.randomBytes(16).toString("hex");
      const bytes = await derive(password, salt, 64);
      if (signup)
        user = await store.register(key, salt + ":" + bytes.toString("hex"));
      else if (
        !user ||
        !crypto.timingSafeEqual(
          bytes,
          Buffer.from(user.hash.split(":")[1], "hex"),
        )
      )
        return res.sendStatus(401);
      res.json({
        token: jwt.sign({ sub: String(user._id) }, secret, {
          expiresIn: "1h",
          algorithm: "HS256",
        }),
      });
    },
  );
  app.use("/api/:month", (req, res, next) => {
    let owner;
    try {
      owner = jwt.verify(
        (req.headers.authorization || "").replace(/^Bearer /, ""),
        secret,
        { algorithms: ["HS256"] },
      ).sub;
    } catch {
      return res.sendStatus(401);
    }
    const month = req.params.month;
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) return res.sendStatus(400);
    res.locals.filter = { owner, month };
    res.locals.key = "ledger:" + owner + ":" + month;
    next();
  });
  // Epoch keys prevent a slow reader from overwriting a newer report.
  async function redis(command, ...args) {
    if (!cache?.isReady) return null;
    try {
      return await cache[command](...args);
    } catch {
      return null;
    }
  }
  app.get("/api/:month/report", async (req, res) => {
    const { key, filter } = res.locals;
    const version = await redis("get", key);
    const snapshot = version && key + ":" + version;
    const cached = snapshot && (await redis("get", snapshot));
    if (cached) return res.json(JSON.parse(cached));
    const report = await store.report(filter);
    if (snapshot)
      await redis("set", snapshot, JSON.stringify(report), { EX: 60 });
    res.json(report);
  });
  app.get("/api/:month/entries", async (req, res) => {
    const page = Number(req.query.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 10000)
      return res.sendStatus(400);
    res.json(await store.list(res.locals.filter, page, 20));
  });
  app.get("/api/:month/export", async (req, res) => {
    const rows = await store.list(res.locals.filter, 1, 10001);
    if (rows.length > 10000) return res.sendStatus(413);
    res
      .attachment("expenses.csv")
      .type("text/csv")
      .send(
        [
          "category,INR",
          ...rows.map((r) => r.category + "," + (r.cents / 100).toFixed(2)),
        ].join("\r\n"),
      );
  });
  async function changed(res, data) {
    await redis("set", res.locals.key, crypto.randomUUID(), { EX: 3600 });
    res.json(data);
  }
  app.post(["/api/:month/entries", "/api/:month/budget"], async (req, res) => {
    const { category, cents, recurring } = req.body || {};
    if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 1e10)
      return res.sendStatus(400);
    const { filter } = res.locals;
    if (req.path.endsWith("/budget")) {
      await store.setLimit(filter, cents);
      return changed(res, { cents });
    }
    if (
      typeof category !== "string" ||
      !/^[A-Za-z][A-Za-z0-9 &-]{0,39}$/.test(category)
    )
      return res.sendStatus(400);
    return changed(
      res,
      await store.add({
        ...filter,
        category,
        cents,
        recurring: recurring === true,
      }),
    );
  });
  app.delete("/api/:month/entries/:id", async (req, res) => {
    const { owner, month } = res.locals.filter;
    if (!/^[a-f0-9]{24}$/.test(req.params.id)) return res.sendStatus(400);
    if (!(await store.remove(owner, month, req.params.id)))
      return res.sendStatus(404);
    return changed(res, { deleted: true });
  });
  app.post("/api/:month/repeat", async (req, res) => {
    const f = res.locals.filter,
      d = new Date(f.month + "-01T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() - 1);
    return changed(res, {
      added: await store.repeat(f, d.toISOString().slice(0, 7)),
    });
  });
  app.use(express.static("dist"));
  app.use((err, req, res, next) =>
    res.sendStatus(
      err.code === 11000
        ? 409
        : err.status === 400
          ? 400
          : err.status === 413
            ? 413
            : 500,
    ),
  );
  return app;
}
module.exports = createApp;
if (require.main === module) {
  require("dotenv").config();
  const store = require("./store");
  const cache = process.env.REDIS_URL
    ? require("redis").createClient({
        url: process.env.REDIS_URL,
        disableOfflineQueue: true,
      })
    : null;
  cache?.on("error", () => console.warn("Cache unavailable"));
  const app = createApp(store, process.env.JWT_SECRET, cache);
  store
    .connect(process.env.MONGODB_URI)
    .then(() => {
      cache?.connect().catch(() => console.warn("Cache disabled"));
      app.listen(3000);
    })
    .catch(() => {
      console.error("Database startup failed");
      process.exit(1);
    });
}
