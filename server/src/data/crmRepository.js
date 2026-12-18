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
          s.Pending_with AS pendingWith, LEFT(s.Comment, 1500) AS comment, ${day('s.Next_followup_Date')} AS due,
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

    /** Email addresses of borrowers and lenders. One field may hold several addresses. */
    async contacts() {
      const of = (table, parent) => queryAll((after) => `
        SELECT c.id, c.emailAddress AS emails, TRIM(p.name) AS company
        FROM ${table} c JOIN ${parent} p ON p.id = c.C_id
        WHERE c.id > ${after} AND c.emailAddress LIKE '%@%' ORDER BY c.id`);
      return (await Promise.all([of('borrowercontactdetailes', 'borrowers'), of('lendercontactdetailes', 'lenders')])).flat();
    },
    /** Phone numbers of borrowers and lenders. One field may hold several numbers. */
    async phones() {
      const of = (table, parent) => queryAll((after) => `
        SELECT c.id, TRIM(c.name) AS name, c.mobileNumber AS phone, TRIM(p.name) AS company
        FROM ${table} c JOIN ${parent} p ON p.id = c.C_id
        WHERE c.id > ${after} AND CHAR_LENGTH(c.mobileNumber) >= 10 ORDER BY c.id`);
      return (await Promise.all([of('borrowercontactdetailes', 'borrowers'), of('lendercontactdetailes', 'lenders')])).flat();
    },
    /** Borrowers, then lenders, with the team member who looks after them. */
    async companies() {
      const of = (table) => queryAll((after) => `
        SELECT p.id, TRIM(p.name) AS name, TRIM(p.owner) AS owner
        FROM ${table} p WHERE p.id > ${after} AND COALESCE(p.isDeleted, 0) = 0 ORDER BY p.id`);
      return (await Promise.all([of('borrowers'), of('lenders')])).flat();
    },
    team: () => query(`
      SELECT TRIM(CONCAT_WS(' ', FirstName, LastName)) AS name, TRIM(Email_address) AS email FROM teammembers`),

    /**
     * What was saved in the CRM in the last 7 days. `updatedAt` is when it was really saved; the CRM's own
     * "lastupdate" is typed by hand and often older. Deals and calls only name their owner, not who typed the change.
     */
    async recentUpdates() {
      const saved = (table) => `${day(`${table}.updatedAt`)} AS updatedOn, DATE_FORMAT(${table}.updatedAt, '%H:%i') AS updatedTime`;
      const recent = (table) => `${table}.updatedAt >= CURDATE() - INTERVAL 7 DAY`;
      const member = "TRIM(CONCAT_WS(' ', m.FirstName, m.LastName))";
      const selects = {
        deal: (after) => `
          SELECT s.St_id AS id, TRIM(COALESCE(b.name, t.name)) AS company, TRIM(l.name) AS lender, ${member} AS owner,
            s.Praposal_status AS status, RIGHT(s.Comment, 300) AS comment, ${saved('s')}
          FROM status_updates s
          LEFT JOIN borrowers b ON b.id = s.borrower_id
          LEFT JOIN traders t ON t.id = s.trader_id
          LEFT JOIN lenders l ON l.id = s.lender_id
          LEFT JOIN teammembers m ON m.TeamM_id = s.teammember_id
          WHERE s.St_id > ${after} AND COALESCE(s.isDeleted, 0) = 0 AND ${recent('s')} ORDER BY s.St_id`,
        call: (after) => `
          SELECT c.id, TRIM(COALESCE(b.name, l.name)) AS company, TRIM(c.owner) AS owner,
            RIGHT(c.comment, 300) AS comment, ${saved('c')}
          FROM callingcalenders c
          LEFT JOIN borrowers b ON b.id = c.borrower_id
          LEFT JOIN lenders l ON l.id = c.lender_id
          WHERE c.id > ${after} AND ${recent('c')} ORDER BY c.id`,
        discussion: (after) => `
          SELECT d.id, TRIM(b.name) AS company, ${member} AS owner, RIGHT(d.summaryofdiscussion, 300) AS comment, ${saved('d')}
          FROM discussions d
          LEFT JOIN borrowers b ON b.id = d.Borrowerid
          LEFT JOIN teammembers m ON m.TeamM_id = d.ownerid
          WHERE d.id > ${after} AND ${recent('d')} ORDER BY d.id`,
        lenderDiscussion: (after) => `
          SELECT d.id, TRIM(l.name) AS company, ${member} AS owner, RIGHT(d.summaryofdiscussion, 300) AS comment, ${saved('d')}
          FROM lender_discussions d
          LEFT JOIN lenders l ON l.id = d.lenderid
          LEFT JOIN teammembers m ON m.TeamM_id = d.ownerid
          WHERE d.id > ${after} AND ${recent('d')} ORDER BY d.id`,
        approval: (after) => `
          SELECT a.Approval_id AS id, TRIM(a.borrower_name) AS company, TRIM(a.lender_name) AS lender,
            COALESCE(NULLIF(TRIM(a.updated_by), ''), ${member}) AS owner, a.lender_approval AS status, ${saved('a')}
          FROM approval_tables a
          LEFT JOIN teammembers m ON m.TeamM_id = a.teammember_id
          WHERE a.Approval_id > ${after} AND ${recent('a')} ORDER BY a.Approval_id`,
      };
      const lists = await Promise.all(Object.entries(selects).map(async ([source, select]) => {
        const kind = source === 'lenderDiscussion' ? 'discussion' : source;
        return (await queryAll(select)).map((row) => ({ ...row, id: `update-${source}-${row.id}`, kind }));
      }));
      return lists.flat();
    },
  };
}
