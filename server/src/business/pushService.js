import { MOBILE_SESSION_DAYS } from './authService.js';

// No names or titles: the text passes through Expo and Google and shows on locked phones.
const MESSAGES = {
  task: { body: 'You have a new task.', data: { path: '/' } },
  note: { body: 'You have a new note about a task you gave.', data: { path: '/inbox' } },
};

export function createPushService({ devices, client, log = console }) {
  return {
    register: (actor, token) => devices.save(actor.id, token),
    unregister: (actor, token) => devices.remove(actor.id, token),

    /** Never throws, so callers need not wait: a failed notification must not fail the work it is about. */
    async notify(userId, kind) {
      try {
        const tokens = await devices.tokensOf(userId, MOBILE_SESSION_DAYS);
        if (!tokens.length) return;
        const results = await client.send(tokens, {
          title: 'Tasks', sound: 'default', priority: 'high', channelId: 'default', ...MESSAGES[kind],
        });
        for (const { token, error } of results) {
          if (error === 'DeviceNotRegistered') await devices.remove(userId, token); // the app was uninstalled
          else if (error) log.error(`A notification was refused: ${error}`);
        }
      } catch (err) {
        log.error(`Sending a notification failed: ${err.message}`);
      }
    },
  };
}
