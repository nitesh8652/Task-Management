import { remember } from './crmService.js';
import { AppError } from './errors.js';

const FRESH_MS = 60_000;
const clean = (text) => (text ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** The borrowers and lenders each person handles, with the deals that are still open. Only reads the CRM. */
export function createPortfolioService({ crm, crmService, log = console }) {
  const load = remember(async () => {
    const [borrowers, lenders, team] = await Promise.all([crm.borrowers(), crm.lenders(), crm.team()]);
    return { borrowers, lenders, team };
  }, FRESH_MS);

  async function read() {
    try {
      return await load();
    } catch (err) {
      log.error(`Reading borrowers and lenders failed: ${err.message}`);
      throw new AppError(502, 'The CRM could not be reached. Please try again.');
    }
  }

  return {
    /**
     * Admins get every company, others only those whose owner in the CRM is them.
     * The email alone decides who someone is in the CRM: a name could be somebody else's.
     */
    async overview(actor) {
      if (!crm.isConfigured) return { configured: false, member: null, borrowers: [], lenders: [] };
      const [{ borrowers, lenders, team }, { items }] = await Promise.all([read(), crmService.followups()]);
      const email = clean(actor.email);
      const member = (email && team.find((m) => clean(m.email) === email)?.name) || null;
      const mine = (company) => Boolean(member) && clean(company.owner) === clean(member);

      const deals = items.filter((i) => i.kind === 'active' || i.kind === 'hold');
      const withDeals = (companies, key, otherSide) => {
        const byCompany = Map.groupBy(deals, (d) => d[key]);
        return companies.filter((c) => actor.role === 'admin' || mine(c)).map((company) => ({
          ...company,
          mine: mine(company),
          deals: (byCompany.get(company.id) ?? []).map(({ id, status, pendingWith, comment, due, daysLate, owner, ...deal }) => (
            { id, with: deal[otherSide], status, pendingWith, comment, due, daysLate, updatedBy: owner })),
        }));
      };
      return {
        configured: true, member,
        borrowers: withDeals(borrowers, 'borrowerId', 'lender'),
        lenders: withDeals(lenders, 'lenderId', 'company'),
      };
    },
  };
}
