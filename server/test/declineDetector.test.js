// Needs no database.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDeclineJudge, refusalIn } from '../src/business/declineDetector.js';

test('refusals are recognised', () => {
  for (const text of [
    'Dear Diya,\nWe are not interested.\nRegards, Rao', 'We have passed the opportunity.', 'We will pass on this opportunity.',
    'Thanks for sharing. We’ll pass.', 'We will have to pass on this one at this time.', 'The proposal has been rejected by our credit team.',
    'Your case is declined.', 'We have declined the proposal.', 'We regret to inform you that we cannot take this ahead.',
    'We will not be able to proceed with this proposal.', 'We are unable to consider the same.', 'We are not proceeding with this.',
    'It does not meet our credit criteria.', 'This is not a good fit for us.', 'The lender has declined the proposal.',
    'Accordingly, we are unable to proceed with the proposal at this stage.', 'Its area is not on our approved list, hence will pass.',
    'We are presently not considering exposure to this segment.', 'We will not be going ahead with the proposal.',
    'This is outside our current policy.', 'We would not like to participate in this transaction.',
    'After an internal discussion with the credit team on your request, we are not\ninterested in this exposure.',
  ]) assert.ok(refusalIn(text), text);
});

test('live deals are not taken for refusals', () => {
  for (const text of [
    'If you are not interested, please let us know.', 'Are you not interested?', 'We are not interested at 14%, but at 12% we are.',
    'The document was rejected, please send it again.', 'We have passed the proposal to our credit team.',
    'Please pass on the proposal to your team.', 'Kindly share the bank statement.', 'We will proceed with the proposal.',
    'We have not received the sheet.', 'Please let us know whether the case is declined.', 'We are interested in this opportunity.',
    'The meeting could not happen, we will support you tomorrow.', 'I will pass the file to Amit.', 'The proposal has not been rejected.',
    'Accordingly, the revised tenure could not be considered in the reported ALM.', 'We are not in a position to accommodate cash collateral.',
    'Earlier, the proposal could not be considered because the rating did not meet your lending criteria.',
    'Pursuing the matter further is not considered economical.', 'Bank A not considered, Bank B under process.',
    'We cannot open the file.', 'We have not yet considered the proposal.', '', undefined,
  ]) assert.equal(refusalIn(text), null, text);
});

test('the AI is only believed with words that are in the mail', async () => {
  const judge = (answer) => createDeclineJudge({ ask: async () => answer })({ subject: 'Loan', text: 'Dear all, let us\nclose this here. Thanks' });
  assert.equal(await judge({ verdict: 'declined', quote: 'Let us close this here.' }), true);
  assert.equal(await judge({ verdict: 'declined', quote: 'we reject it' }), false);
  assert.equal(await judge({ verdict: 'declined', quote: '' }), false);
  assert.equal(await judge({ verdict: 'unsure', quote: 'let us close this here' }), false);
  assert.equal(createDeclineJudge(undefined), null);
});
