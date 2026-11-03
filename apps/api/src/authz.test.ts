import { describe, expect, it } from "vitest";
import { canCreateBranch, canEditBranch, canSeeBranch, type Membership } from "./authz.ts";

const ORG = "org-1";
const OTHER_ORG = "org-2";
const branchA = { id: "branch-a", orgId: ORG };
const branchB = { id: "branch-b", orgId: ORG };
const foreign = { id: "branch-x", orgId: OTHER_ORG };

const owner: Membership = { orgId: ORG, role: "owner", branchIds: [] };
const manager: Membership = { orgId: ORG, role: "manager", branchIds: ["branch-a"] };
const staff: Membership = { orgId: ORG, role: "staff", branchIds: ["branch-a"] };

describe("canSeeBranch", () => {
  it("lets an owner see every branch of their organization", () => {
    expect(canSeeBranch([owner], branchA)).toBe(true);
    expect(canSeeBranch([owner], branchB)).toBe(true);
  });

  it("limits managers and staff to the branches they are assigned", () => {
    for (const m of [manager, staff]) {
      expect(canSeeBranch([m], branchA)).toBe(true);
      expect(canSeeBranch([m], branchB)).toBe(false);
    }
  });

  it("never crosses organizations, even for an owner", () => {
    expect(canSeeBranch([owner], foreign)).toBe(false);
  });

  it("denies a user with no membership", () => {
    expect(canSeeBranch([], branchA)).toBe(false);
  });

  it("is not fooled by a branch id from another organization in branchIds", () => {
    const sneaky: Membership = { orgId: ORG, role: "manager", branchIds: ["branch-x"] };
    expect(canSeeBranch([sneaky], foreign)).toBe(false);
  });
});

describe("canEditBranch", () => {
  it("allows owners on every branch of their organization", () => {
    expect(canEditBranch([owner], branchB)).toBe(true);
  });

  it("allows managers on their own branches only", () => {
    expect(canEditBranch([manager], branchA)).toBe(true);
    expect(canEditBranch([manager], branchB)).toBe(false);
  });

  it("never allows staff", () => {
    expect(canEditBranch([staff], branchA)).toBe(false);
  });

  it("never crosses organizations", () => {
    expect(canEditBranch([owner], foreign)).toBe(false);
  });
});

describe("canCreateBranch", () => {
  it("allows only owners of that organization", () => {
    expect(canCreateBranch([owner], ORG)).toBe(true);
    expect(canCreateBranch([manager], ORG)).toBe(false);
    expect(canCreateBranch([staff], ORG)).toBe(false);
    expect(canCreateBranch([owner], OTHER_ORG)).toBe(false);
    expect(canCreateBranch([], ORG)).toBe(false);
  });
});
