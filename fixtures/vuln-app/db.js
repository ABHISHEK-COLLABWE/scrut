// INTENTIONALLY VULNERABLE — RepoRadar test fixture. Never deploy.
const mysql = require("mysql");
const config = require("./config");

module.exports = mysql.createConnection({
  host: config.DB_HOST,
  user: config.DB_USER,
  password: config.DB_PASS,
  database: config.DB_NAME,
});
