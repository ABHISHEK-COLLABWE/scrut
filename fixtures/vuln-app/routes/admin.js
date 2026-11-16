// INTENTIONALLY VULNERABLE — RepoRadar test fixture. Never deploy.
const express = require("express");
const router = express.Router();
const db = require("../db");

// No authentication middleware anywhere in this file.

router.delete("/delete-user/:id", (req, res) => {
  db.query("DELETE FROM users WHERE id = " + req.params.id, (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ deleted: true });
  });
});

router.get("/all-users", (req, res) => {
  db.query("SELECT * FROM users", (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows); // full PII dump, no auth
  });
});

module.exports = router;
