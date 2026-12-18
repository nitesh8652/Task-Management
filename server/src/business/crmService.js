import { AppError } from './errors.js';

const FRESH_MS = 60_000;
const DIRECTORY_FRESH_MS = 60 * 60_000;

/** Keeps a loader's answer for a while. Callers at the same time share one request; failures are not kept. */
function remember(load, maxAge) {
  let saved = null;
  return () => {
    if (!saved || Date.now() - saved.at > maxAge) {
      const entry = { at: Date.now(), value: load() };
      entry.value.catch(() => { if (saved === entry) saved = null; });
      saved = entry;
    }
    return saved.value;
  };
}

/** The CRM writes the same person as "Diya", "diya " and "Diya Limbachiya". */
function unifyOwners(items) {
  const fullNames = [...new Set(items.map((i) => i.owner).filter((name) => name?.includes(' ')))];
  return items.map((item) => {
    const name = item.owner?.trim().toLowerCase();
    const matches = fullNames.filter((full) => full.toLowerCase() === name || full.toLowerCase().split(' ')[0] === name);
    return { ...item, owner: (matches.length === 1 ? matches[0] : item.owner) || null };
  });
}

export function createCrmService({ crm, log = console }) {
  const load = remember(async () => {
    const lists = await Promise.all([crm.openProposals(), crm.calls(), crm.endingMandates()]);
    return { items: unifyOwners(lists.flat()).sort((a, b) => b.daysLate - a.daysLate), loadedAt: new Date().toISOString() };
  }, FRESH_MS);
  const loadDirectory = remember(async () => {
    const [contacts, team, phones, companies] = await Promise.all([crm.contacts(), crm.team(), crm.phones(), crm.companies()]);
    return { contacts, phones, companies, team: team.map((m) => m.email).filter(Boolean), members: team };
  }, DIRECTORY_FRESH_MS);
  const loadUpdates = remember(() => crm.recentUpdates(), FRESH_MS);

  return {
    /** Every open follow-up: { id, kind, company, lender, owner, status, pendingWith, comment, due, daysLate, updatedOn }. */
    async followups() {
      if (!crm.isConfigured) return { configured: false, items: [] };
      try {
        return { configured: true, ...await load() };
      } catch (err) {
        log.error(`Reading the CRM failed: ${err.message}`);
        throw new AppError(502, 'The CRM could not be reached. Please try again.');
      }
    },

    /** Deals, calls, discussions and approvals saved in the last 7 days. */
    async recentUpdates() {
      if (!crm.isConfigured) return [];
      try {
        return await loadUpdates();
      } catch (err) {
        log.error(`Reading the CRM updates failed: ${err.message}`);
        throw new AppError(502, 'The CRM could not be reached. Please try again.');
      }
    },

    /** Known addresses. Gmail also works without the CRM, only without company names. */
    async directory() {
      const empty = { contacts: [], phones: [], companies: [], team: [], members: [] };
      if (!crm.isConfigured) return empty;
      try {
        return await loadDirectory();
      } catch (err) {
        log.error(`Reading the CRM contacts failed: ${err.message}`);
        return empty;
      }
    },
  };
}
