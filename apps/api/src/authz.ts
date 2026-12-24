// Who may do what, in one place (Blueprint §10: role checks on every staff endpoint,
// enforced by branch). Pure functions over the caller's memberships; routes load the
// memberships and the branch, then ask here.

export type Role = "owner" | "manager" | "staff";

export interface Membership {
  orgId: string;
  role: Role;
  /** Branches a manager or staff member is assigned to. Ignored for owners. */
  branchIds: string[];
}

interface BranchRef {
  id: string;
  orgId: string;
}

const membershipFor = (memberships: Membership[], orgId: string) =>
  memberships.find((m) => m.orgId === orgId);

const assigned = (m: Membership, branch: BranchRef) =>
  m.role === "owner" || m.branchIds.includes(branch.id);

export function canSeeBranch(memberships: Membership[], branch: BranchRef): boolean {
  const m = membershipFor(memberships, branch.orgId);
  return m !== undefined && assigned(m, branch);
}

/** Branch settings: owners anywhere in their organization, managers on their branches. */
export function canEditBranch(memberships: Membership[], branch: BranchRef): boolean {
  const m = membershipFor(memberships, branch.orgId);
  return m !== undefined && m.role !== "staff" && assigned(m, branch);
}

/** The restaurant's name and look: owners only. */
export function canEditOrganization(memberships: Membership[], orgId: string): boolean {
  return membershipFor(memberships, orgId)?.role === "owner";
}

export function canCreateBranch(memberships: Membership[], orgId: string): boolean {
  return membershipFor(memberships, orgId)?.role === "owner";
}
