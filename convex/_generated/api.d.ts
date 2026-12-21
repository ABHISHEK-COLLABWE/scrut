/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as crons from "../crons.js";
import type * as functions__health from "../functions/_health.js";
import type * as functions_billing from "../functions/billing.js";
import type * as functions_chunks from "../functions/chunks.js";
import type * as functions_events from "../functions/events.js";
import type * as functions_findings from "../functions/findings.js";
import type * as functions_funnel from "../functions/funnel.js";
import type * as functions_health from "../functions/health.js";
import type * as functions_jobs from "../functions/jobs.js";
import type * as functions_scans from "../functions/scans.js";
import type * as functions_tokens from "../functions/tokens.js";
import type * as functions_users from "../functions/users.js";
import type * as functions_waitlist from "../functions/waitlist.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  crons: typeof crons;
  "functions/_health": typeof functions__health;
  "functions/billing": typeof functions_billing;
  "functions/chunks": typeof functions_chunks;
  "functions/events": typeof functions_events;
  "functions/findings": typeof functions_findings;
  "functions/funnel": typeof functions_funnel;
  "functions/health": typeof functions_health;
  "functions/jobs": typeof functions_jobs;
  "functions/scans": typeof functions_scans;
  "functions/tokens": typeof functions_tokens;
  "functions/users": typeof functions_users;
  "functions/waitlist": typeof functions_waitlist;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
