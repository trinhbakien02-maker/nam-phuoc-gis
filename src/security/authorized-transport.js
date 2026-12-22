import { authorizeProjectAction } from './authorization-policy.js';

/**
 * D1.2 local guard around an injected transport.
 * Re-reads session and membership immediately before EACH push.
 * This is a deterministic test adapter, NOT a production security boundary.
 */
export function createAuthorizedTransport({
  sessionProvider,
  membershipProvider,
  project_id = 'NAM PHUOC 2027',
  action = 'survey.create',
  transport
} = {}) {
  if (typeof sessionProvider !== 'function' ||
      typeof membershipProvider !== 'function' ||
      !transport || typeof transport.pushChange !== 'function') {
    throw new TypeError('Session, membership and transport providers are required.');
  }

  return {
    async pushChange(change) {
      const [session, membership] = await Promise.all([
        sessionProvider(),
        membershipProvider()
      ]);
      const decision = authorizeProjectAction({
        session, membership, project_id, action
      });
      if (!decision.allowed) {
        const error = new Error(`Sync blocked: ${decision.reason}`);
        error.code = 'AUTHORIZATION_DENIED';
        error.reason = decision.reason;
        throw error;
      }
      return transport.pushChange(change);
    }
  };
}
