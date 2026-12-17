const PAGE = 500; // the CRM returns at most this many rows per query

/**
 * Reads the CRM through its read-only MCP server, with one JSON-RPC call per query.
 * The URL contains the access key, so it never goes into messages or logs.
 */
export function createCrmRepository({ url }, fetch = globalThis.fetch) {
  async function query(sql) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'run_query', arguments: { sql } },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`CRM answered HTTP ${res.status}`);
    // The answer is either plain JSON or a one-message event stream.
    const data = text.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5)).join('');
    const { result, error } = JSON.parse(data || text);
    const content = result?.content?.[0]?.text;
    if (error || result?.isError || !content) throw new Error(`CRM query failed: ${error?.message ?? content ?? 'no answer'}`);
    return JSON.parse(content).rows;
  }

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
    isConfigured: Boolean(url),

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
    teamEmails: async () => (await query('SELECT Email_address AS email FROM teammembers')).map((r) => r.email),
  };
}
