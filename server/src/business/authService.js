import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { badRequest, forbidden, unauthorized } from './errors.js';
import { toLogin } from './userService.js';

export const SESSION_DAYS = 7;
export const MOBILE_SESSION_DAYS = 30;
// Compared against when the login is unknown, so response time doesn't reveal who has an account.
const DUMMY_HASH = bcrypt.hashSync('unused', 12);

const sha256 = (text) => createHash('sha256').update(text).digest();

export function createAuthService({ db, users, userService, crmMembers, secret, log = console }) {
  const publicUser = ({ passwordHash, tokenVersion, ...user }) => user;
  const sign = (user, days = SESSION_DAYS) =>
    jwt.sign({ sub: String(user.id), v: user.tokenVersion }, secret, { expiresIn: `${days}d` });

  async function session(id, days) {
    const user = await users.findCredentials({ id });
    return { user: publicUser(user), token: sign(user, days) };
  }

  /** The CRM's team member with this email and password, if any. The CRM stores its passwords unencrypted. */
  async function crmMember(login, password) {
    if (!login?.includes('@')) return undefined;
    try {
      const member = await crmMembers.findByEmail(login);
      return member?.password && timingSafeEqual(sha256(member.password), sha256(password)) ? member : undefined;
    } catch (err) {
      log.error(`Reading the CRM's team for a login failed: ${err.code ?? err.message}`); // accounts of this app still work
      return undefined;
    }
  }

  /** The account of a CRM team member. Their first login creates it, always as employee. */
  async function crmAccount(login, password, user) {
    const member = await crmMember(login, password);
    if (!member || user) return member && user;
    if (!(await users.anyExists())) return undefined; // the first account is the admin's
    try {
      // Nobody knows this password, so only the one in the CRM works, also after it changes there.
      await userService.insert({
        name: (member.name || login).slice(0, 80), email: login, password: randomBytes(32).toString('hex'), role: 'employee',
      });
    } catch (err) {
      if (err.status !== 409) throw err; // 409: another login at the same moment created it
    }
    return users.findCredentials({ login });
  }

  return {
    needsSetup: async () => !(await users.anyExists()),

    /** Creates the first admin. Only possible while there are no users at all. */
    async setup(input) {
      const id = await db.transaction(async (tx) => {
        if (await users.anyExists(tx)) throw forbidden('Setup is already done. Please log in.');
        return userService.insert({ ...input, role: 'admin' }, tx);
      });
      return session(id);
    },

    /** `login` is the person's email or, if they have none, their name. The password is that of this app or of the CRM. */
    async login({ login, password }, days) {
      const name = toLogin(login);
      const known = await users.findCredentials({ login: name });
      const matches = await bcrypt.compare(password, known?.passwordHash ?? DUMMY_HASH);
      const user = known && matches ? known : await crmAccount(name, password, known);
      if (!user?.active) throw unauthorized('Wrong email, name or password.');
      return { user: publicUser(user), token: sign(user, days) };
    },

    async authenticate(token) {
      let payload;
      try {
        payload = jwt.verify(token ?? '', secret, { algorithms: ['HS256'] });
      } catch {
        throw unauthorized();
      }
      const user = await users.findCredentials({ id: Number(payload.sub) });
      if (!user?.active || user.tokenVersion !== payload.v) throw unauthorized();
      return publicUser(user);
    },

    async changePassword(userId, { currentPassword, newPassword }, days) {
      const user = await users.findCredentials({ id: userId });
      if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
        if (await crmMember(user.email, currentPassword)) throw badRequest('This is your CRM password. Change it in the CRM.');
        throw badRequest('Your current password is wrong.');
      }
      await users.updatePassword(userId, await bcrypt.hash(newPassword, 12));
      return session(userId, days);
    },
  };
}
