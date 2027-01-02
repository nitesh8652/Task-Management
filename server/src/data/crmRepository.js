import { createMcpClient } from './mcpClient.js';

const PAGE = 500; // the CRM returns at most this many rows per query

/** Reads the CRM through its read-only MCP server. */
export function createCrmRepository({ url }, fetch = globalThis.fetch) {
  const server = createMcpClient({ url, name: 'CRM' }, fetch);
  const query = async (sql) => JSON.parse(await server.call('run_query', { sql })).rows;

  /** All rows of a query, page by page. `select` gets the last id so far and must sort by id. */
  async function queryAll(select) {
    const rows = [];
    for (let page; !page || page.length === PAGE;) {
      page = await query(`${select(rows.at(-1)?.id ?? 0)} LIMIT ${PAGE}`);
      rows.push(...page);
    }
    return rows;
  }

  const day = (column) => `DATE_FORMAT(${column}, '%Y-%m-%d')`;
  const toItem = (kind) => ({ id, daysLate, ...row }) =>
    ({ ...row, id: `${kind}-${id}`, kind, daysLate: Number(daysLate) }); // the CRM sends some numbers as text

  return {
    isConfigured: server.isConfigured,

    /** Proposals that can still lead to a loan. A trader can take the borrower's place. */
    async openProposals() {
      const rows = await queryAll((after) => `
        SELECT s.St_id AS id, TRIM(COALESCE(b.name, t.name)) AS company, TRIM(l.name) AS lender,
          TRIM(CONCAT_WS(' ', m.FirstName, m.LastName)) AS owner, s.Praposal_status AS status,
          s.borrower_id AS borrowerId, s.lender_id AS lenderId, s.Pending_with AS pendingWith, LEFT(s.Comment, 1500) AS comment, ${day('s.Next_followup_Date')} AS due,
          DATEDIFF(CURDATE(), s.Next_followup_Date) AS daysLate, ${day('s.lastupdate')} AS updatedOn
        FROM status_updates s
        LEFT JOIN borrowers b ON b.id = s.borrower_id
        LEFT JOIN traders t ON t.id = s.trader_id
        LEFT JOIN lenders l ON l.id = s.lender_id
        LEFT JOIN teammembers m ON m.TeamM_id = s.teammember_id
        WHERE s.St_id > ${after} AND COALESCE(s.isDeleted, 0) = 0 AND COALESCE(b.isDeleted, 0) = 0
          AND COALESCE(s.Praposal_status, '') NOT IN ('Declined', 'Disbursed') AND s.Next_followup_Date IS NOT NULL
        ORDER BY s.St_id`);
      return rows.map((row) => toItem(row.status === 'On Hold' ? 'hold' : 'active')(row));
    },

    async calls() {
      const rows = await queryAll((after) => `
        SELECT c.id, TRIM(COALESCE(b.name, l.name)) AS company, TRIM(c.owner) AS owner, LEFT(c.comment, 1500) AS comment,
          ${day('c.nextcallingdate')} AS due, DATEDIFF(CURDATE(), c.nextcallingdate) AS daysLate,
          ${day('c.lastspokenon')} AS updatedOn
        FROM callingcalenders c
        LEFT JOIN borrowers b ON b.id = c.borrower_id
        LEFT JOIN lenders l ON l.id = c.lender_id
        WHERE c.id > ${after} AND c.nextcallingdate IS NOT NULL ORDER BY c.id`);
      return rows.map(toItem('call'));
    },

    /** Mandates that end in the next 30 days. */
    async endingMandates() {
      const rows = await queryAll((after) => `
        SELECT id, TRIM(company_name) AS company, TRIM(follow_up_person) AS owner,
          ${day('expiry_date_of_mandate')} AS due, DATEDIFF(CURDATE(), expiry_date_of_mandate) AS daysLate
        FROM mandates WHERE id > ${after}
          AND expiry_date_of_mandate >= CURDATE() AND expiry_date_of_mandate < CURDATE() + INTERVAL 31 DAY
        ORDER BY id`);
      return rows.map(toItem('mandate'));
    },

    /** Email addresses and phone numbers of borrowers and lenders. One field may hold several. */
    async contacts() {
      const of = (table, parent) => queryAll((after) => `
        SELECT c.id, COALESCE(c.emailAddress, '') AS emails, c.mobileNumber AS phones, TRIM(p.name) AS company
        FROM ${table} c JOIN ${parent} p ON p.id = c.C_id
        WHERE c.id > ${after} AND (c.emailAddress LIKE '%@%' OR c.mobileNumber <> '') ORDER BY c.id`);
      return (await Promise.all([of('borrowercontactdetailes', 'borrowers'), of('lendercontactdetailes', 'lenders')])).flat();
    },

    /** Companies with the name of the team member who handles them (owner). */
    borrowers: () => queryAll((after) => `
      SELECT b.id, TRIM(b.name) AS name, TRIM(b.owner) AS owner, b.city, b.state, b.loanTypes, b.creditRating AS rating,
        b.active_status AS activeStatus, b.focus_status AS focusStatus,
        (SELECT ${day('MAX(d.last_discussion_date)')} FROM discussions d WHERE d.Borrowerid = b.id) AS spokenOn
      FROM borrowers b WHERE b.id > ${after} AND COALESCE(b.isDeleted, 0) = 0 ORDER BY b.id`),
    lenders: () => queryAll((after) => `
      SELECT l.id, TRIM(l.name) AS name, TRIM(l.owner) AS owner, l.city, l.state, l.loanTypes, l.minCreditRating AS rating,
        l.active_status AS activeStatus, l.focus_status AS focusStatus,
        (SELECT ${day('MAX(d.last_discussion_date)')} FROM lender_discussions d WHERE d.lenderid = l.id) AS spokenOn
      FROM lenders l WHERE l.id > ${after} AND COALESCE(l.isDeleted, 0) = 0 ORDER BY l.id`),

    team: () => query(`
      SELECT TRIM(CONCAT_WS(' ', FirstName, LastName)) AS name, TRIM(Email_address) AS email FROM teammembers`),
  };
}
