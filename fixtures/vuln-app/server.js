// INTENTIONALLY VULNERABLE — RepoRadar test fixture. Never deploy.
const express = require("express");
const mysql = require("mysql");
const jwt = require("jsonwebtoken");
const config = require("./config");
const adminRoutes = require("./routes/admin");

const app = express();
app.use(express.json());

// VULN: wide-open CORS (CWE-942)
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  next();
});

const db = mysql.createConnection({
  host: config.DB_HOST,
  user: config.DB_USER,
  password: config.DB_PASS,
  database: config.DB_NAME,
});

// VULN: debug mode on in production (CWE-489)
const DEBUG = true;
if (DEBUG) {
  app.use("/debug", (req, res) => {
    res.json({ env: process.env, stack: new Error().stack, cwd: process.cwd() });
  });
}

// VULN: SQL injection via string concatenation (CWE-89)
app.get("/api/users/search", (req, res) => {
  const q = req.query.q;
  db.query("SELECT * FROM users WHERE name LIKE '%" + q + "%'", (err, rows) => {
    if (err) return res.status(500).json({ error: err.message, sql: err.sql });
    res.json(rows);
  });
});

// VULN: JWT with weak secret and no expiry check on verify (CWE-347)
app.post("/api/login", (req, res) => {
  const { username, password } = req.body;
  db.query(
    `SELECT * FROM users WHERE username = '${username}' AND password = '${password}'`,
    (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });
      if (rows.length === 0) return res.status(401).json({ error: "bad creds" });
      const token = jwt.sign({ user: rows[0].username, role: rows[0].role }, config.JWT_SECRET);
      res.json({ token });
    }
  );
});

// VULN: admin routes mounted with no authentication middleware (CWE-306)
app.use("/api/admin", adminRoutes);

// VULN: command injection via eval on user input (CWE-95)
app.post("/api/calc", (req, res) => {
  const expr = req.body.expression;
  res.json({ result: eval(expr) });
});

app.listen(3000, () => console.log("vuln-app on :3000"));
