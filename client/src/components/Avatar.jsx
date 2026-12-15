import { createAvatar } from '@dicebear/core';
import * as lorelei from '@dicebear/lorelei';

const cache = new Map();

/** Draws a random but stable face from the user's seed, in the browser. */
function avatarUri(seed) {
  if (!cache.has(seed)) {
    cache.set(seed, createAvatar(lorelei, {
      seed,
      backgroundColor: ['cfe2fd', 'bcd7fb', 'd5ecf7', 'd9e0fb'],
    }).toDataUri());
  }
  return cache.get(seed);
}

export function Avatar({ user, className = 'size-6' }) {
  return <img src={avatarUri(user.avatarSeed)} alt="" className={`shrink-0 rounded-full ${className}`} />;
}
