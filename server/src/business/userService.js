import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { badRequest, conflict, notFound } from './errors.js';

/** What people log in with: their email or, without one, their name. */
export const toLogin = (text) => text.trim().toLowerCase().replace(/\s+/g, ' ');
function loginOf({ name, email }) {
  if (!email && name.includes('@')) throw badRequest('A name without an email cannot contain @.');
  return toLogin(email || name);
}

async function uniqueLogin({ email }, work) {
  try {
    return await work();
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      throw conflict(email ? 'Someone already uses this email.' : 'Someone already logs in with this name. Add an email or change the name.');
    }
    throw err;
  }
}

export function createUserService({ users, calendarService, gmailService }) {
  async function insert({ name, email, password, role }, tx) {
    const passwordHash = await bcrypt.hash(password, 12);
    const avatarSeed = randomBytes(8).toString('hex');
    const login = loginOf({ name, email });
    return uniqueLogin({ email }, () => users.create({ name, login, passwordHash, role, avatarSeed }, tx));
  }

  return {
    insert,
    create: async (input) => users.findById(await insert(input)),

    /** Admins see everyone; employees see the active people they can give tasks to. */
    list: (actor) => users.list({ activeOnly: actor.role !== 'admin' }),

    async update(actor, id, { password, ...changes }) {
      const user = await users.findById(id);
      if (!user || user.email?.endsWith('@deleted.invalid')) throw notFound('That person no longer exists.');
      const next = { ...user, ...changes };
      // Admins can't lock themselves out, so there is always at least one admin.
      if (id === actor.id && (next.role !== 'admin' || !next.active)) {
        throw badRequest('You cannot remove your own admin access.');
      }
      if (id === actor.id && password) throw badRequest('Use "Change password" for your own account.');
      const login = loginOf(next);
      await uniqueLogin(next, () => users.update(id, { ...next, login }));
      if (password) await users.updatePassword(id, await bcrypt.hash(password, 12));
      return users.findById(id);
    },

    /** The person disappears from the app. Tasks they gave or received stay, under their name. */
    async remove(actor, id) {
      if (id === actor.id) throw badRequest('You cannot delete your own account.');
      if (!(await users.remove(id))) throw notFound('That person no longer exists.');
      await Promise.all([calendarService.disconnect({ id }), gmailService.disconnect({ id })]);
    },
  };
}
