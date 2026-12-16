const TEXT = '#0b1422'; // near-black, in light and dark mode

/**
 * One light PANTONE Fashion, Home + Interiors (TCX) colour per person. Codes and names are Pantone's;
 * the hex values are the usual screen versions. The most different ones come first, and TEXT has a
 * contrast of at least 9 to 1 on each. Changing the order changes everyone's colour; add new (light)
 * colours at the end.
 */
export const PALETTE = [
  ['14-4317', 'Cool Blue', '#a5c5d9'],
  ['14-1128', 'Buff Orange', '#ffbb7c'],
  ['13-0220', 'Paradise Green', '#b2e79f'],
  ['14-2710', 'Lilac Sachet', '#e9adca'],
  ['11-0619', 'Flan', '#f6e3b4'],
  ['14-0115', 'Foam Green', '#b4c79c'],
  ['12-5410', 'Bleached Aqua', '#bce3df'],
  ['13-1520', 'Rose Quartz', '#f7cac9'],
  ['13-5414', 'Ice Green', '#87d8c3'],
  ['14-1310', 'Cameo Rose', '#d7b8ab'],
  ['12-0633', 'Canary Yellow', '#dfd87e'],
  ['14-1419', 'Peach Pearl', '#ffb2a5'],
  ['14-0935', 'Jojoba', '#dabe81'],
  ['12-0313', 'Seafoam Green', '#cbd5b1'],
  ['13-4720', 'Tanager Turquoise', '#91dce8'],
  ['13-0532', 'Celery Green', '#c5cc7b'],
  ['13-1031', 'Apricot Sherbet', '#facd9e'],
  ['11-0622', 'Yellow Iris', '#eee78e'],
  ['14-1241', 'Orange Chiffon', '#f9aa7d'],
  ['13-0117', 'Green Ash', '#a0daa9'],
  ['12-0109', 'Ambrosia', '#d2e7ca'],
  ['13-6110', 'Mist Green', '#aacebc'],
  ['13-1016', 'Wheat', '#dec5a5'],
  ['13-2010', 'Orchid Pink', '#f3bbca'],
].map(([code, name, hex]) => ({ label: `PANTONE ${code} TCX ${name}`, hex, text: TEXT }));

/** A person's colour. With more people than colours, the colours start over. */
export const colorOf = (person) => PALETTE[person.colorIndex % PALETTE.length];

/** Background and text in a person's colour, or undefined when we don't know who it is. */
export function personStyle(person) {
  if (person?.colorIndex == null) return undefined;
  const { hex, text } = colorOf(person);
  return { backgroundColor: hex, color: text };
}
