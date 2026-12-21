import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMatcher, namePattern } from '../src/business/whatsappMatcher.js';
import { createWhatsappService } from '../src/business/whatsappService.js';
import { createWhatsappRepository, parseMessages } from '../src/data/whatsappRepository.js';

const at = (text) => Date.parse(`${text}+05:30`);
const says = (time, text, sender = '919000000001') => ({ at: at(`2026-12-20T${time}`), sender, text });

test('chats and messages are read from the text of the server', async () => {
  const texts = {
    list_chats: 'PNB- CMSPL- LAP  |  group  |  last: 2026-12-21 10:42  |  id: 12@g.us\n9198@x  |  direct  |  last: 2026-12-21 10:00  |  id: 5@broadcast\n919876543210  |  direct  |  last: 2026-12-20 09:00  |  id: 7@lid',
    read_chat: 'Chat: x (group), 2 messages\n[2026-12-16 13:33] 919876543210: Any update?\nAlso send: insurance\n[2026-12-21 10:42] Me: ok',
  };
  const whatsapp = createWhatsappRepository({ url: 'http://wa.test' }, async (url, { body }) => new Response(JSON.stringify({
    result: { content: [{ type: 'text', text: texts[JSON.parse(body).params.name] }] },
  })));
  assert.deepEqual((await whatsapp.chats(14)).map((c) => [c.id, c.name, c.isGroup]), [['12@g.us', 'PNB- CMSPL- LAP', true], ['7@lid', '919876543210', false]]);
  assert.deepEqual(await whatsapp.messages('12@g.us', 14), [
    { at: at('2026-12-16T13:33'), sender: '919876543210', text: 'Any update?\nAlso send: insurance' },
    { at: at('2026-12-21T10:42'), sender: 'Me', text: 'ok' },
  ]);
  assert.deepEqual(parseMessages("No messages in 'x' in the last 14 days."), []);
});

test('company names are found as people write them', () => {
  const finds = (company, text) => namePattern(company).test(text);
  assert.ok(finds('VEDIKA CREDIT CAPITAL LIMITED', 'talk to vedika today'));
  assert.ok(finds('Purple Bean Agro Industries Private Limited', 'Purple Bean - CUB'));
  assert.ok(finds('Cargo Motors Solutions Private Limited', 'PNB- CMSPL- LAP'));
  assert.ok(finds('SAVE FINANCIAL SERVICES PRIVATE LIMITED', 'Save data is shared'));
  assert.ok(!finds('SAVE FINANCIAL SERVICES PRIVATE LIMITED', 'please save the file'));
  assert.ok(finds('City Union Bank', 'meeting with City Union tomorrow'));
  assert.ok(!finds('City Union Bank', 'he lives in the city'));
  assert.ok(!finds('Oasis Securities Limited', 'securities received'));
  assert.equal(namePattern('Finance Limited'), null);
});

test('messages are found by number, by chat name and by name in the text', () => {
  const chats = [
    { id: 'a', name: '919876543210', isGroup: false, messages: [says('10:00', 'data sent'), says('12:00', 'thanks')] },
    { id: 'b', name: 'Vedika - CUB', isGroup: true, messages: [says('11:00', 'sanctioned')] },
    { id: 'c', name: 'Team', isGroup: true, messages: [says('08:00', 'lunch'), says('08:30', 'x'), says('09:00', 'vedika paid the fee'), says('09:05', 'great')] },
    // A hidden number, shown for two chats
    { id: 'd', name: '919999911111', isGroup: false, messages: [says('10:30', 'wrong one')] },
    { id: 'e', name: '919999911111', isGroup: false, messages: [says('10:31', 'wrong two')] },
  ];
  const find = createMatcher(chats, [{ company: 'Vedika Credit', phones: '98765 43210 / 9999911111' }]);
  const texts = (since) => find('Vedika Credit', at(`2026-12-20T${since}`)).map((m) => m.text);
  assert.deepEqual(texts('00:00'), ['x', 'vedika paid the fee', 'great', 'data sent', 'sanctioned', 'thanks']);
  assert.deepEqual(texts('10:30'), ['sanctioned', 'thanks'], 'only what came after the entry was updated');
  assert.equal(find('Vedika Credit', 0).find((m) => m.text === 'data sent').chat, '+919876543210');
  assert.deepEqual(find('Unknown Co', 0), []);
});

test('an entry is settled only with words that are in a message, and until it changes or someone puts it back', async () => {
  const messages = [says('10:00', 'We have received the insurance copy, thanks')];
  let answer; let asked = 0; let reads = 0;
  const service = createWhatsappService({
    whatsapp: {
      isConfigured: true,
      chats: async () => [{ id: 'b', name: 'Vedika - CUB', isGroup: true, last: '2026-12-20 10:00' }],
      messages: async () => { reads += 1; return [...messages]; },
    },
    crmService: { directory: async () => ({ contacts: [{ company: 'Vedika Credit', phones: null }] }) },
    ai: { maxBytes: () => 9000, ask: async ({ inTurn }) => { assert.ok(inTurn); asked += 1; if (answer instanceof Error) throw answer; return answer; } },
    now: () => at('2026-12-21T12:00'), log: { error: () => {} },
  });
  const point = (key) => ({ key, company: 'Vedika Credit', since: 0, about: { key } });
  const settledWith = async (key, given) => { answer = given; await service.check([point(key)]); return service.settledBy(key)?.quote; };
  const quote = 'received the insurance copy';
  assert.equal(await settledWith('a', { verdict: 'settled', quote, reason: '' }), quote);
  assert.equal(await settledWith('b', { verdict: 'settled', quote: 'the loan is paid', reason: '' }), undefined, 'an invented quote');
  assert.equal(await settledWith('c', { verdict: 'open', quote, reason: '' }), undefined);
  assert.equal(await settledWith('d', { verdict: 'settled', quote: 'thanks', reason: '' }), undefined, 'one word proves nothing');
  assert.equal(reads, 1, 'an unchanged chat is not read again');

  asked = 0;
  assert.deepEqual(await service.check([point('a')]), { state: 'ok', matched: 1, settled: 1 });
  assert.equal(asked, 0, 'the same messages are not judged twice');
  service.keepPending('a');
  await service.check([point('a')]);
  assert.equal(service.settledBy('a'), undefined);

  answer = new Error('down');
  assert.equal((await service.check([point('e')])).state, 'error');
  assert.equal(await service.companyIn('Call vedika about the fee'), 'Vedika Credit');
  await assert.rejects(service.check([point('f')], { signal: AbortSignal.abort() }), { name: 'AbortError' });
});
