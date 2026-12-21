import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAiQueue } from '../src/data/aiQueue.js';

const settle = () => new Promise(setImmediate);

test('AI requests run one at a time in order, people before background work', async () => {
  const queue = createAiQueue();
  const started = [];
  const finish = {};
  const add = (name, options) => {
    const { signal } = options;
    return queue.run(() => { started.push(name); return new Promise((resolve, reject) => { finish[name] = { resolve, reject }; }); }, { signal, ...options });
  };
  const stops = Object.fromEntries(['a', 'b', 'c', 'd'].map((name) => [name, new AbortController()]));
  const signalOf = (name) => ({ signal: stops[name].signal });
  const a = add('a', signalOf('a'));
  const background = add('background', { background: true });
  const b = add('b', signalOf('b'));
  const c = add('c', signalOf('c'));
  const d = add('d', signalOf('d'));
  assert.deepEqual(started, ['a']);
  assert.deepEqual(['a', 'b', 'c', 'd'].map((name) => queue.ahead(stops[name].signal)), [null, 1, 2, 3]);

  stops.b.abort();
  await assert.rejects(b, { name: 'AbortError' });
  assert.equal(queue.ahead(stops.c.signal), 1, 'the others move up');
  finish.a.reject(new Error('failed'));
  await assert.rejects(a, /failed/);
  await settle();
  assert.deepEqual(started, ['a', 'c'], 'a failure does not block the queue');
  finish.c.resolve('answer');
  assert.equal(await c, 'answer');
  await settle();
  finish.d.resolve();
  await d;
  await settle();
  assert.deepEqual(started, ['a', 'c', 'd', 'background']);
  finish.background.resolve();
  await background;
  await assert.rejects(queue.run(() => assert.fail(), signalOf('b')), { name: 'AbortError' });
});
