import { cronJobs } from "convex/server";

const crons = cronJobs();

// Convex native answer to the Vercel cron that pings /api/health daily.
// Wired to a real health mutation when the functions land (Plan Task 3+);
// keeping the Vercel cron intact until then, since /api/health stays alive.
export default crons;
