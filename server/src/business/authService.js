import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { badRequest, forbidden, unauthorized } from './errors.js';
import { toLogin } from './userService.js';

export const SESSION_DAYS = 7;
export const MOBILE_SESSION_DAYS = 30;
// Compared against when the login is unknown, so response time doesn't reveal who has an account.
const DUMMY_HASH = bcrypt.hashSync('unused', 12);

export function createAuthService({ db, users, userService, secret }) {
  const publicUser = ({ passwordHash, tokenVersion, ...user }) => user;
  const sign = (user, days = SESSION_DAYS) =>
    jwt.sign({ sub: String(user.id), v: user.tokenVersion }, secret, { expiresIn: `${days}d` });

  async function session(id, days) {
    const user = await users.findCredentials({ id });
    return { user: publicUser(user), token: sign(user, days) };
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

    /** `login` is the person's email or, if they have none, their name. */
    async login({ login, password }, days) {
      const user = await users.findCredentials({ login: toLogin(login) });
      const matches = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
      if (!user || !matches || !user.active) throw unauthorized('Wrong email, name or password.');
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
        throw badRequest('Your current password is wrong.');
      }
      await users.updatePassword(userId, await bcrypt.hash(newPassword, 12));
      return session(userId, days);
    },
  };
}
