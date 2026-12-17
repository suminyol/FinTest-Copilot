import { expect, test } from '../../src/fixtures/index.js';
import { expectApiError } from '../../src/api/LoanApi.js';

test.describe('Authorization API', () => {
  test(
    'applicant cannot approve or reject applications',
    { tag: '@RBAC-API-001' },
    async ({ api, applicant }) => {
      const app = await api.createApplicationOrFail(applicant.token);
      await expectApiError(await api.approve(applicant.token, app.id), 403, 'FORBIDDEN');
      await expectApiError(
        await api.reject(applicant.token, app.id, 'Self rejection attempt'),
        403,
        'FORBIDDEN',
      );
      await expectApiError(await api.adminStats(applicant.token), 403, 'FORBIDDEN');
      const after = (await (await api.getApplication(applicant.token, app.id)).json()).data;
      expect(after.status).toBe('SUBMITTED');
      expect(after.decision).toBeNull();
    },
  );

  test(
    'unauthenticated requests are rejected',
    { tag: '@RBAC-API-002' },
    async ({ api, applicant }) => {
      await expectApiError(await api.listApplications(), 401, 'AUTH_REQUIRED');
      const [h, p, s] = applicant.token.split('.');
      const tampered = `${h}.${p}.${s!.slice(0, -4)}AAAA`;
      await expectApiError(await api.listApplications(tampered), 401, 'AUTH_INVALID');
      await expectApiError(await api.qa('/test-cases'), 401, 'AUTH_REQUIRED');
      // An applicant token is authenticated but has no QA permissions.
      await expectApiError(await api.qa('/test-cases', applicant.token), 403, 'FORBIDDEN');
    },
  );

  test(
    "applicant cannot read another applicant's records via API",
    { tag: '@RBAC-API-003' },
    async ({ api, approvedLoan }) => {
      const intruder = await api.newApplicant('Curious Applicant');
      const id = approvedLoan.id;
      await expectApiError(
        await api.getApplication(intruder.token, id),
        404,
        'APPLICATION_NOT_FOUND',
      );
      await expectApiError(await api.getHistory(intruder.token, id), 404, 'APPLICATION_NOT_FOUND');
      await expectApiError(
        await api.getRepayments(intruder.token, id),
        404,
        'APPLICATION_NOT_FOUND',
      );
      await expectApiError(
        await api.updateApplication(intruder.token, id, { loanAmount: 20_000 }),
        404,
        'APPLICATION_NOT_FOUND',
      );
      const own = (await (await api.listApplications(intruder.token)).json()).data;
      expect(own).toHaveLength(0);
    },
  );
});
