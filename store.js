const db = require("mongoose");
const account = db.model(
  "Account",
  new db.Schema({ email: { type: String, unique: true }, hash: String }),
);
const ledger = new db.Schema({
  owner: String,
  month: String,
  category: String,
  cents: Number,
  recurring: Boolean,
  source: String,
});
ledger.index({ owner: 1, month: 1, _id: -1 });
ledger.index(
  { owner: 1, month: 1, source: 1 },
  { unique: true, partialFilterExpression: { source: { $type: "string" } } },
);
const entry = db.model("LedgerEntry", ledger);
const limit = new db.Schema({ owner: String, month: String, cents: Number });
limit.index({ owner: 1, month: 1 }, { unique: true });
const budget = db.model("MonthlyLimit", limit);
module.exports = {
  async connect(uri) {
    await db.connect(uri);
    await Promise.all([account.init(), entry.init(), budget.init()]);
  },
  register: (email, hash) => account.create({ email, hash }),
  find: (email) => account.findOne({ email }),
  add: (data) => entry.create(data),
  list: (filter, page, count) =>
    entry
      .find(filter)
      .sort({ _id: -1 })
      .skip((page - 1) * count)
      .limit(count)
      .lean(),
  remove: async (owner, month, id) =>
    (await entry.deleteOne({ owner, month, _id: id })).deletedCount,
  setLimit: (filter, cents) =>
    budget.updateOne(filter, { $set: { cents } }, { upsert: true }),
  async report(filter) {
    const [groups, cap] = await Promise.all([
      entry.aggregate([
        { $match: filter },
        { $group: { _id: "$category", cents: { $sum: "$cents" } } },
        { $sort: { _id: 1 } },
      ]),
      budget.findOne(filter),
    ]);
    const total = groups.reduce((sum, g) => sum + g.cents, 0);
    return {
      groups,
      total,
      budget: cap?.cents ?? null,
      over: !!cap && total > cap.cents,
    };
  },
  async repeat({ owner, month }, previous) {
    let added = 0;
    for await (const row of entry
      .find({ owner, month: previous, recurring: true })
      .cursor()) {
      const source = row.source || String(row._id);
      const result = await entry.updateOne(
        { owner, month, source },
        {
          $setOnInsert: {
            category: row.category,
            cents: row.cents,
            recurring: true,
          },
        },
        { upsert: true },
      );
      added += result.upsertedCount;
    }
    return added;
  },
};
