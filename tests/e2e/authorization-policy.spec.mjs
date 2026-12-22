import { test, expect } from '@playwright/test';

test('D1 mock authorization denies missing, expired and mismatched sessions or membership', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { authorizeProjectAction } = await import('/src/security/authorization-policy.js');
    const session = { subject: 'synthetic-user-1', expires_at: new Date(Date.now()+60000).toISOString() };
    const membership = { subject: 'synthetic-user-1', project_id: 'NAM PHUOC 2027', role: 'field_surveyor', status: 'active' };
    return {
      noSession: authorizeProjectAction({ membership, project_id: 'NAM PHUOC 2027', action: 'survey.create' }),
      expired: authorizeProjectAction({ session: { ...session, expires_at: new Date(Date.now()-1000).toISOString() }, membership, project_id: 'NAM PHUOC 2027', action: 'survey.create' }),
      wrongSubject: authorizeProjectAction({ session, membership: { ...membership, subject: 'other-user' }, project_id: 'NAM PHUOC 2027', action: 'survey.create' }),
      wrongProject: authorizeProjectAction({ session, membership, project_id: 'OTHER PROJECT', action: 'survey.create' }),
      inactive: authorizeProjectAction({ session, membership: { ...membership, status: 'revoked' }, project_id: 'NAM PHUOC 2027', action: 'survey.create' })
    };
  });
  expect(result.noSession.reason).toBe('unauthenticated');
  expect(result.expired.reason).toBe('unauthenticated');
  for (const key of ['wrongSubject','wrongProject','inactive']) expect(result[key].allowed).toBe(false);
});

test('D1 role matrix grants only explicitly listed permissions and denies unknown actions', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { authorizeProjectAction, listRolePermissions } = await import('/src/security/authorization-policy.js');
    const roles = ['project_admin','field_surveyor','technical_reviewer','construction_monitor','viewer'];
    const session = { subject: 'synthetic-user', expires_at: new Date(Date.now()+60000).toISOString() };
    const checks = roles.map(role => {
      const membership = { subject: session.subject, project_id: 'NAM PHUOC 2027', role, status: 'active' };
      return { role, permissions: listRolePermissions(role),
        canRead: authorizeProjectAction({session,membership,project_id:'NAM PHUOC 2027',action:'project.read'}).allowed,
        canManageMembers: authorizeProjectAction({session,membership,project_id:'NAM PHUOC 2027',action:'members.manage'}).allowed,
        unknown: authorizeProjectAction({session,membership,project_id:'NAM PHUOC 2027',action:'superuser.root'}).allowed
      };
    });
    const unknownRole = authorizeProjectAction({session,
      membership:{subject:session.subject,project_id:'NAM PHUOC 2027',role:'owner',status:'active'},
      project_id:'NAM PHUOC 2027',action:'project.read'});
    return {checks,unknownRole};
  });
  expect(result.checks).toHaveLength(5);
  for (const role of result.checks) {
    expect(role.canRead).toBe(true);
    expect(role.unknown).toBe(false);
  }
  expect(result.checks.filter(x => x.canManageMembers).map(x => x.role)).toEqual(['project_admin']);
  expect(result.unknownRole.reason).toBe('unknown_role');
  expect(result.checks.find(x=>x.role==='viewer').permissions).toEqual(['project.read']);
});

test('D1 mock policy never treats device identity as authentication', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { authorizeProjectAction } = await import('/src/security/authorization-policy.js');
    return authorizeProjectAction({ device_id:'trusted-device-01',
      membership:{subject:'synthetic-user',project_id:'NAM PHUOC 2027',role:'project_admin',status:'active'},
      project_id:'NAM PHUOC 2027',action:'members.manage' });
  });
  expect(result).toEqual({ allowed:false, reason:'unauthenticated' });
});
