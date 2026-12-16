import { colorOf } from '../lib/colors.js';

/** First letters of the first and last name: "Nitesh Salian" becomes NS, "Tannu" becomes T. */
function initialsOf(name) {
  const words = name.trim().split(/\s+/);
  return [words[0], ...words.slice(1).slice(-1)].map((word) => [...word][0] ?? '').join('').toUpperCase();
}

/** A person's initials on their own colour. Decorative: their name is always next to it. */
export function Avatar({ user, className = 'size-6' }) {
  const { hex, text } = colorOf(user);
  return (
    <svg viewBox="0 0 40 40" aria-hidden className={`shrink-0 rounded-full ${className}`}>
      <rect width="40" height="40" fill={hex} />
      <text x="20" y="20" dy="0.35em" textAnchor="middle" fill={text} fontSize="16" fontWeight="600">{initialsOf(user.name)}</text>
    </svg>
  );
}
