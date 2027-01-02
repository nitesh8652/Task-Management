/** Logins of the CRM's team, read straight from its database: passwords must not pass through the MCP server. Never written. */
export function createCrmMemberRepository(db, { database } = {}) {
  return {
    /** { name, email, password } or undefined. An email that several people share belongs to nobody. */
    async findByEmail(email) {
      if (!database) return undefined;
      const rows = await db.query(
        `SELECT TRIM(CONCAT_WS(' ', FirstName, LastName)) AS name, LOWER(TRIM(Email_address)) AS email, password
         FROM ??.teammembers WHERE LOWER(TRIM(Email_address)) = ? LIMIT 2`, [database, email]);
      return rows.length === 1 ? rows[0] : undefined;
    },
  };
}
