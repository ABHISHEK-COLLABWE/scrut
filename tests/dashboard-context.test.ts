import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The dashboard identity path must not pay a Clerk Backend API round trip just
 * because the page needs a name and an avatar. The mirrored User row already
 * carries them; currentUser() is the fallback for an account with no row yet.
 * These tests pin both halves so a future refactor cannot quietly put the
 * 500–1000ms call back on every dashboard render.
 */

const h = vi.hoisted(() => ({
  state: { userId: null as string | null },
  currentUser: vi.fn(),
  getByClerk: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(async () => ({ userId: h.state.userId })),
  currentUser: h.currentUser,
}));

vi.mock("@scrut/db", () => ({
  data: { users: { getByClerk: h.getByClerk } },
}));

const { getDashboardContext } = await import("../apps/web/src/lib/auth");

const row = {
  id: "user_row",
  clerkId: "user_test",
  email: "engineer@example.com",
  firstName: "Ada",
  lastName: "Lovelace",
  name: "Ada Lovelace",
  imageUrl: "https://img.example.test/ada.png",
  role: "user",
  plan: "pro",
  planStatus: "active",
  planRenewsAt: new Date("2099-01-01T00:00:00Z"),
  planEventAt: null,
  dodoCustomerId: "cus_1",
  dodoSubscriptionId: "sub_1",
  emailVerifiedAt: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

beforeEach(() => {
  h.state.userId = "user_test";
  h.currentUser.mockReset();
  h.getByClerk.mockReset();
});

describe("getDashboardContext", () => {
  it("uses the mirrored row and never calls Clerk when the profile exists", async () => {
    h.getByClerk.mockResolvedValue(row);

    const ctx = await getDashboardContext("user_test");

    expect(h.currentUser).not.toHaveBeenCalled();
    expect(h.getByClerk).toHaveBeenCalledWith("user_test");
    expect(ctx.viewer).toEqual({
      firstName: "Ada",
      email: "engineer@example.com",
      imageUrl: "https://img.example.test/ada.png",
    });
    expect(ctx.liveUrlScans).toBe(true);
    expect(ctx.billing).toMatchObject({ isPro: true, canManage: true, cancelled: false });
  });

  it("falls back to Clerk only when the mirror row has not been written", async () => {
    h.getByClerk.mockResolvedValue(null);
    h.currentUser.mockResolvedValue({
      firstName: "Grace",
      primaryEmailAddress: { emailAddress: "grace@example.com" },
      imageUrl: null,
    });

    const ctx = await getDashboardContext();

    expect(h.currentUser).toHaveBeenCalledTimes(1);
    expect(ctx.viewer).toEqual({
      firstName: "Grace",
      email: "grace@example.com",
      imageUrl: null,
    });
    expect(ctx.liveUrlScans).toBe(false);
  });

  it("allows live URL scans during an active trial and locks them after it ends", async () => {
    h.getByClerk.mockResolvedValue({
      ...row,
      plan: "free",
      planStatus: "inactive",
      planRenewsAt: null,
      planEventAt: null,
      dodoCustomerId: null,
      dodoSubscriptionId: null,
      trialStartedAt: new Date(),
    });
    const active = await getDashboardContext("user_test");
    expect(active.liveUrlScans).toBe(true);
    expect(active.trial.active).toBe(true);
    expect(active.trial.endsAt).not.toBeNull();

    h.getByClerk.mockResolvedValue({
      ...row,
      plan: "free",
      planStatus: "inactive",
      planRenewsAt: null,
      planEventAt: null,
      dodoCustomerId: null,
      dodoSubscriptionId: null,
      trialStartedAt: new Date("2020-01-01T00:00:00Z"),
    });
    const ended = await getDashboardContext("user_test");
    expect(ended.liveUrlScans).toBe(false);
    expect(ended.trial.active).toBe(false);
  });

  it("reads nothing when signed out", async () => {
    h.state.userId = null;

    const ctx = await getDashboardContext();

    expect(h.getByClerk).not.toHaveBeenCalled();
    expect(h.currentUser).not.toHaveBeenCalled();
    expect(ctx).toEqual({
      viewer: null,
      liveUrlScans: false,
      billing: null,
      trial: { active: false, endsAt: null },
    });
  });
});