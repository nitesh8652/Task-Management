import { createMcpClient } from './mcpClient.js';

const MAX_CHATS = 200; // the server lists no more
const MAX_MESSAGES = 300; // per chat, the newest
const CHAT = /^(.*?) {2}\| {2}(group|direct) {2}\| {2}last: (.*?) {2}\| {2}id: (\S+)$/;
const MESSAGE = /^\[(\d{4}-\d\d-\d\d) (\d\d:\d\d)\] ([^:\n]{1,120}): ?/;
const toTime = (day, time) => Date.parse(`${day}T${time}:00+05:30`);

/** "[2026-12-14 15:55] 9199...: text", where the text may go on over several lines -> [{ at, sender, text }] */
export function parseMessages(answer) {
  const messages = [];
  for (const line of answer.split('\n').slice(1)) { // the first line names the chat
    const [start, day, time, sender] = MESSAGE.exec(line) ?? [];
    if (start) messages.push({ at: toTime(day, time), sender: sender.trim(), text: line.slice(start.length) });
    else if (messages.length) messages.at(-1).text += `\n${line}`;
  }
  return messages;
}

/** Reads WhatsApp through its read-only MCP server. */
export function createWhatsappRepository({ url } = {}, fetch = globalThis.fetch) {
  const server = createMcpClient({ url, name: 'WhatsApp' }, fetch);
  return {
    isConfigured: server.isConfigured,

    /** Chats with a message in the last days, newest first: { id, name, isGroup, last }. Without status updates and broadcasts. */
    async chats(days) {
      const answer = await server.call('list_chats', { limit: MAX_CHATS, active_in_last_days: days });
      return answer.split('\n').map((line) => CHAT.exec(line.trimEnd()))
        .filter((found) => found && !found[4].endsWith('@broadcast'))
        .map(([, name, type, last, id]) => ({ id, name: name.trim(), isGroup: type === 'group', last }));
    },
    /** Oldest first. */
    messages: async (chatId, days) => parseMessages(await server.call('read_chat', { chat: chatId, days, limit: MAX_MESSAGES })),
  };
}
