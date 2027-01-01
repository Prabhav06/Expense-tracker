import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
type Group = { _id: string; cents: number };
type Row = Group & { category: string; recurring: boolean };
type Report = {
  total: number;
  budget: number | null;
  over: boolean;
  groups: Group[];
};
const money = (c: number) =>
  (c / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });
function App() {
  const [token, auth] = useState(""),
    [month, select] = useState(new Date().toISOString().slice(0, 7)),
    [page, go] = useState(1),
    [version, reload] = useState(0);
  const [report, summary] = useState<Report>(),
    [rows, show] = useState<Row[]>([]),
    [error, warn] = useState("");
  async function call(
    path: string,
    body?: unknown,
    method = body ? "POST" : "GET",
  ) {
    const r = await fetch("/api/" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
    });
    if (!r.ok) {
      if (r.status === 401) auth("");
      throw Error(
        (
          {
            401: "Sign in again or check your credentials",
            409: "Account already exists",
            400: "Check your input",
            429: "Please wait before signing in again",
          } as Record<number, string>
        )[r.status] || "Request failed (" + r.status + ")",
      );
    }
    return r;
  }
  useEffect(() => {
    let active = true;
    summary(undefined);
    show([]);
    if (token && month)
      Promise.all(
        ["report", "entries?page=" + page].map((p) =>
          call(month + "/" + p).then((r) => r.json()),
        ),
      )
        .then(([a, b]) => {
          if (active) {
            summary(a);
            show(b);
          }
        })
        .catch((e) => {
          if (active) warn(e.message);
        });
    return () => {
      active = false;
    };
  }, [token, month, page, version]);
  async function act(path: string, data?: unknown, method?: string) {
    warn("");
    try {
      const r = await call(token ? month + "/" + path : path, data, method);
      if (!token) {
        auth((await r.json()).token);
        go(1);
      } else if (path === "export") {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(await r.blob());
        a.download = month + ".csv";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      } else {
        go(1);
        reload((v) => v + 1);
      }
    } catch (e) {
      warn((e as Error).message);
    }
  }
  return (
    <main>
      <header>
        <h1>Monthly ledger</h1>
        {token && <button onClick={() => auth("")}>Sign out</button>}
      </header>
      <p role="alert">{error}</p>
      {!token ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const path =
              (e.nativeEvent as SubmitEvent).submitter?.id || "login";
            act(path, Object.fromEntries(new FormData(e.currentTarget)));
          }}
        >
          <input name="email" type="email" placeholder="Email" required />
          <input
            type="password"
            name="password"
            minLength={10}
            maxLength={128}
            placeholder="Password (10+ characters)"
            required
          />
          <button id="login">Sign in</button>
          <button id="register">Register</button>
        </form>
      ) : (
        <>
          <section>
            <input
              aria-label="Reporting month"
              type="month"
              value={month}
              min="2000-01"
              max="2099-12"
              onChange={(e) => {
                select(e.target.value);
                go(1);
              }}
            />
            <button onClick={() => act("repeat", {})}>
              Copy recurring expenses from last month
            </button>
            <button onClick={() => act("export")}>Export CSV</button>
          </section>
          {report && (
            <article>
              <h2>
                {money(report.total)} spent{" "}
                {report.budget !== null && "of " + money(report.budget)}
              </h2>
              {report.over && <strong>Over budget</strong>}
              {report.groups.map((g) => (
                <p key={g._id}>
                  {g._id} <meter value={g.cents} max={report.total} />{" "}
                  {money(g.cents)}
                </p>
              ))}
            </article>
          )}
          {["budget", "entries"].map((path) => (
            <form
              key={path}
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                act(path, {
                  category: f.get("category"),
                  recurring: f.has("recurring"),
                  cents: Math.round(Number(f.get("amount")) * 100),
                });
              }}
            >
              {path === "entries" && (
                <>
                  <input
                    name="category"
                    required
                    pattern="[A-Za-z][A-Za-z0-9 &\\-]{0,39}"
                    placeholder="Category"
                  />
                  <label>
                    <input type="checkbox" name="recurring" /> Monthly
                  </label>
                </>
              )}
              <input
                type="number"
                name="amount"
                step="0.01"
                min="0.01"
                placeholder="Amount in INR"
                required
              />
              <button>
                {path === "entries" ? "Add expense" : "Set budget"}
              </button>
            </form>
          ))}
          {rows.map((r) => (
            <section key={r._id}>
              {r.category} {r.recurring && " (monthly)"} {money(r.cents)}
              <button
                onClick={() => act("entries/" + r._id, undefined, "DELETE")}
              >
                Remove
              </button>
            </section>
          ))}
          <button disabled={page === 1} onClick={() => go(page - 1)}>
            Previous
          </button>{" "}
          Page {page}{" "}
          <button disabled={rows.length < 20} onClick={() => go(page + 1)}>
            Next
          </button>
        </>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
