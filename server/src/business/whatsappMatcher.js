const BEFORE = 1; // messages kept around one that names the company: people name it once and then just talk
const AFTER = 5;

// Words many companies share. They do not tell one from another.
const GENERIC = new Set(`private pvt limited ltd llp and of the co company corporation corp inc finance financial financials finserv fincorp
  fincap finlease finvest services service capital credit credits bank banking housing home microfinance micro microfin leasing investment
  investments securities solutions industries enterprises holdings group foundation nbfc mfi india indian`.split(/\s+/));
// Company names that are also everyday words count only with a capital letter, or together with their second word.
const EVERYDAY = new Set(`save share choice money first royal city union global united real new star smart trust future light prime growth
  power gold silver grip national state central south north east west progress support target unity vision`.split(/\s+/));

const digitsOf = (text) => (/^[+\d\s()-]+$/.test(text) ? text.replace(/\D/g, '') : '');
/** The last ten digits, which are the same with and without the country code. */
const phoneOf = (text) => {
  const digits = digitsOf(text);
  return digits.length >= 10 && digits.length <= 13 ? digits.slice(-10) : null;
};
const phonesIn = (field) => (field ?? '').split(/[,;/\n]/).map((part) => phoneOf(part.trim())).filter(Boolean);
const capitalised = (word) => `(?:${word[0].toUpperCase()}${word.slice(1)}|${word.toUpperCase()})`;
const LEGAL = ['private', 'pvt', 'limited', 'ltd'];

/** How people write a company in a chat: its first own word or words, or its initials ("CMSPL"). Null when nothing is left. */
export function namePattern(company) {
  const words = (company ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const own = words.filter((word) => !GENERIC.has(word));
  const patterns = [];
  if (own[0]?.length >= 4 && !EVERYDAY.has(own[0])) patterns.push(new RegExp(`\\b${own[0]}\\b`, 'i'));
  else if (own.length > 1) patterns.push(new RegExp(`\\b${own[0]}[\\s-]*${own[1]}\\b`, 'i'));
  else if (own[0]?.length >= 3) patterns.push(new RegExp(`\\b${capitalised(own[0])}\\b`));
  const initials = (list) => list.filter((w) => !['and', 'of', 'the'].includes(w)).map((w) => w[0]).join('').toUpperCase();
  const short = [initials(words), initials(words.filter((w) => !LEGAL.includes(w)))].filter((letters) => letters.length >= 3);
  for (const letters of new Set(short)) patterns.push(new RegExp(`\\b${letters}\\b`));
  return patterns.length ? { test: (text) => patterns.some((pattern) => pattern.test(text)) } : null;
}

/**
 * Finds the messages that may be about a company. A chat counts as a whole when its name shows the company or a number the CRM
 * has for it; elsewhere a message counts when it names the company or comes from such a number, with a few around it.
 * chats: [{ id, name, isGroup, messages }]; contacts: the CRM's [{ company, phones }].
 */
export function createMatcher(chats, contacts) {
  // WhatsApp hides some numbers, and the server then shows one number for many chats. Such a number says nothing.
  const uses = new Map();
  for (const { name, isGroup } of chats) {
    const phone = isGroup ? null : phoneOf(name);
    if (phone) uses.set(phone, (uses.get(phone) ?? 0) + 1);
  }
  const phones = new Map();
  for (const { company, phones: field } of contacts) {
    if (!company) continue;
    if (!phones.has(company)) phones.set(company, new Set());
    for (const phone of phonesIn(field)) if (!(uses.get(phone) > 1)) phones.get(company).add(phone);
  }
  const labelOf = ({ name, isGroup }) => {
    if (isGroup || !digitsOf(name)) return name;
    return uses.get(phoneOf(name)) === 1 ? `+${digitsOf(name)}` : 'a direct chat';
  };

  return (company, since) => {
    const pattern = namePattern(company);
    const numbers = phones.get(company) ?? new Set();
    const found = [];
    for (const chat of chats) {
      const { messages } = chat;
      const isTheirs = pattern?.test(chat.name) || (!chat.isGroup && numbers.has(phoneOf(chat.name)));
      const keep = new Set();
      messages.forEach(({ sender, text }, i) => {
        if (isTheirs) keep.add(i);
        else if (pattern?.test(text) || numbers.has(phoneOf(sender))) {
          for (let n = Math.max(0, i - BEFORE); n <= Math.min(messages.length - 1, i + AFTER); n += 1) keep.add(n);
        }
      });
      for (const i of keep) if (messages[i].at >= since) found.push({ ...messages[i], chat: labelOf(chat) });
    }
    return found.sort((a, b) => a.at - b.at);
  };
}
