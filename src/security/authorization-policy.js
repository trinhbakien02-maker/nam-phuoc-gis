/**
 * D1 mock authorization policy.
 * This is a local test contract only: it is NOT server-side security or a production ACL.
 * Unknown roles/actions fail closed. Project membership is checked separately from session.
 */
export const D1_ROLES = Object.freeze([
  'project_admin', 'field_surveyor', 'technical_reviewer',
  'construction_monitor', 'viewer'
]);

const PERMISSIONS = Object.freeze({
  project_admin: ['project.read','survey.create','survey.edit_own','survey.review',
    'household.verify','risk.submit','risk.review','apms.recommendation_review',
    'members.manage','data.export_identifiable','data.archive'],
  field_surveyor: ['project.read','survey.create','survey.edit_own','risk.submit'],
  technical_reviewer: ['project.read','survey.review','household.verify','risk.review',
    'apms.recommendation_review'],
  construction_monitor: ['project.read','construction.update','risk.submit'],
  viewer: ['project.read']
});

export function authorizeProjectAction({ session, membership, project_id, action } = {}) {
  if (!session || typeof session.subject !== 'string' || !session.subject.trim() ||
      !Number.isFinite(Date.parse(session.expires_at)) || Date.parse(session.expires_at) <= Date.now()) {
    return { allowed: false, reason: 'unauthenticated' };
  }
  if (!membership || membership.status !== 'active' ||
      membership.subject !== session.subject || membership.project_id !== project_id ||
      membership.project_id !== 'NAM PHUOC 2027') {
    return { allowed: false, reason: 'project_membership_required' };
  }
  if (!D1_ROLES.includes(membership.role)) {
    return { allowed: false, reason: 'unknown_role' };
  }
  if (typeof action !== 'string' || !PERMISSIONS[membership.role].includes(action)) {
    return { allowed: false, reason: 'permission_denied' };
  }
  return { allowed: true, reason: 'allowed', role: membership.role, project_id };
}

export function listRolePermissions(role) {
  return D1_ROLES.includes(role) ? [...PERMISSIONS[role]] : [];
}
