import { personStyle } from '../lib/colors.js';

/** A person's name in their own colour. Pass children to show something else of theirs, like a task title. */
export function NameTag({ user, children = user.name, className = '' }) {
  return (
    <strong style={personStyle(user)}
      className={`rounded-md box-decoration-clone px-1.5 py-0.5 font-semibold break-words ${className}`}>
      {children}
    </strong>
  );
}
