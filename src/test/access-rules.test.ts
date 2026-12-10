import { describe, expect, it } from "vitest";

import { canViewCatalog } from "@/lib/catalog-access";
import { errorKey } from "@/lib/errors";
import {
  assignableRoles,
  canChangeRole,
  canRemoveMember,
  canResetAuthenticator,
  INVITE_VALID_DAYS,
  invitationStatus,
  MAX_AUTHENTICATORS,
  requiresAuthenticator,
  resolveGate,
} from "@/lib/roles";

describe("Roles", () => {
  it("an admin invites up to admin; only an owner can name an owner", () => {
    expect(assignableRoles("owner")).toContain("owner");
    expect(assignableRoles("admin")).toEqual(["admin", "regia", "operatore", "viewer"]);
    expect(assignableRoles("regia")).toEqual([]);
    expect(assignableRoles("operatore")).toEqual([]);
    expect(assignableRoles("viewer")).toEqual([]);
  });

  it("an admin cannot change or remove an owner", () => {
    expect(canChangeRole("admin", { role: "owner", isSelf: false })).toBe(false);
    expect(canRemoveMember("admin", { role: "owner", isSelf: false })).toBe(false);
    expect(canChangeRole("admin", { role: "regia", isSelf: false })).toBe(true);
    expect(canChangeRole("owner", { role: "owner", isSelf: false })).toBe(true);
  });

  it("nobody changes their own role", () => {
    expect(canChangeRole("owner", { role: "owner", isSelf: true })).toBe(false);
    expect(canChangeRole("admin", { role: "admin", isSelf: true })).toBe(false);
  });

  it("only an owner resets another member's authenticator", () => {
    expect(canResetAuthenticator("owner", { role: "admin", isSelf: false })).toBe(true);
    expect(canResetAuthenticator("owner", { role: "owner", isSelf: true })).toBe(false);
    expect(canResetAuthenticator("admin", { role: "viewer", isSelf: false })).toBe(false);
  });
});

describe("Authenticator code", () => {
  it("is required for owner and admin only, with at most two apps", () => {
    expect(requiresAuthenticator("owner")).toBe(true);
    expect(requiresAuthenticator("admin")).toBe(true);
    expect(requiresAuthenticator("regia")).toBe(false);
    expect(requiresAuthenticator("operatore")).toBe(false);
    expect(requiresAuthenticator("viewer")).toBe(false);
    expect(MAX_AUTHENTICATORS).toBe(2);
  });

  it("sends a new person without an organization to create one", () => {
    expect(resolveGate({ roles: [], currentLevel: "aal1", verifiedAuthenticators: 0 })).toBe(
      "onboarding",
    );
  });

  it("makes an owner or admin register an app before entering", () => {
    for (const role of ["owner", "admin"] as const) {
      expect(resolveGate({ roles: [role], currentLevel: "aal1", verifiedAuthenticators: 0 })).toBe(
        "enroll-authenticator",
      );
      expect(resolveGate({ roles: [role], currentLevel: "aal1", verifiedAuthenticators: 1 })).toBe(
        "verify-code",
      );
      expect(resolveGate({ roles: [role], currentLevel: "aal2", verifiedAuthenticators: 1 })).toBe(
        "ready",
      );
    }
    // Admin in one organization is enough, whatever the role in the others.
    expect(
      resolveGate({ roles: ["viewer", "admin"], currentLevel: "aal1", verifiedAuthenticators: 0 }),
    ).toBe("enroll-authenticator");
  });

  it("lets the other roles in without an app", () => {
    expect(
      resolveGate({ roles: ["regia", "viewer"], currentLevel: "aal1", verifiedAuthenticators: 0 }),
    ).toBe("ready");
  });
});

describe("Invitations", () => {
  const base = { accepted_at: null, revoked_at: null, expires_at: "2026-12-17T10:00:00Z" };
  const expiry = new Date(base.expires_at).getTime();

  it("last 7 days", () => {
    expect(INVITE_VALID_DAYS).toBe(7);
  });

  it("are pending until they expire, are used or are revoked", () => {
    expect(invitationStatus(base, expiry - 1)).toBe("pending");
    expect(invitationStatus(base, expiry)).toBe("expired");
    expect(invitationStatus({ ...base, accepted_at: "2026-12-11T10:00:00Z" }, expiry - 1)).toBe(
      "used",
    );
    expect(invitationStatus({ ...base, revoked_at: "2026-12-11T10:00:00Z" }, expiry - 1)).toBe(
      "revoked",
    );
  });
});

describe("Catalog on the published site", () => {
  it("opens for owner and admin only", () => {
    const published = { isDev: false, hostname: "streamplus.example.com" };
    expect(canViewCatalog({ ...published, role: "owner" })).toBe(true);
    expect(canViewCatalog({ ...published, role: "admin" })).toBe(true);
    expect(canViewCatalog({ ...published, role: "regia" })).toBe(false);
    expect(canViewCatalog(published)).toBe(false);
  });
});

describe("Database rule messages", () => {
  it("are translated rather than shown raw", () => {
    expect(errorKey({ message: "last_owner" })).toBe("err.lastOwner");
    expect(errorKey({ message: "cannot_change_own_role" })).toBe("err.ownRole");
    expect(errorKey({ message: "admin_cannot_touch_owner" })).toBe("err.adminOwner");
    expect(errorKey({ code: "invalid_credentials", message: "x" })).toBe("err.invalidCredentials");
    expect(errorKey(new Error("boom"))).toBe("err.generic");
  });
});
