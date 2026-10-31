/**
 * The data package.
 *
 * Convex is the only backend. This package owns the admin client and the
 * domain-shaped wrappers over the internal Convex functions; callers never
 * import a Convex function reference directly.
 */
export { data, toScan, toFinding, toEvent } from "./convex/index.js";
export type {
  UserRow,
  ScanRow,
  FindingRow,
  EventRow,
  ScanWithChildren,
  DataLayer,
} from "./convex/index.js";
