import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { badRequest, conflict, notFound } from './errors.js';

async function uniqueEmail(work) {
  try {
    return await work();
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('Someone already uses this email.');
    throw err;
  }
}

export function createUserService({ users }) {
  async function insert({ name, email, password, role }, tx) {
    const passwordHash = await bcrypt.hash(password, 12);
    const avatarSeed = randomBytes(8).toString('hex');
    return uniqueEmail(() => users.create({ name, email, passwordHash, role, avatarSeed }, tx));
  }

  return {
    insert,
    create: async (input) => users.findById(await insert(input)),

    /** Admins see everyone; employees see the active people they can give tasks to. */
    list: (actor) => users.list({ activeOnly: actor.role !== 'admin' }),

    async update(actor, id, { password, ...changes }) {
      const user = await users.findById(id);
      if (!user) throw notFound('That person no longer exists.');
      const next = { ...user, ...changes };
      // Admins can't lock themselves out, so there is always at least one admin.
      if (id === actor.id && (next.role !== 'admin' || !next.active)) {
        throw badRequest('You cannot remove your own admin access.');
      }
      if (id === actor.id && password) throw badRequest('Use "Change password" for your own account.');
      await uniqueEmail(() => users.update(id, next));
      if (password) await users.updatePassword(id, await bcrypt.hash(password, 12));
      return users.findById(id);
    },
  };
}
