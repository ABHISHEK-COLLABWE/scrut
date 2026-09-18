# vuln-app (VibeSec fixture)

INTENTIONALLY VULNERABLE sample app used to test and demo VibeSec scans.

Contains seeded flaws: hardcoded secrets, committed `.env`, unauthenticated admin
routes, SQL injection, `eval` on user input, wildcard CORS, debug endpoint,
dangerous old dependencies.

**Never deploy this anywhere. Never point it at a real database.**

To scan it: `cd fixtures/vuln-app && zip -r ../../vuln-app.zip .` then upload
`vuln-app.zip` through the VibeSec UI.
