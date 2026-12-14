/** "Monday, 14 December" for the home header. */
export function isoWeekday(d = new Date()): string {
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}
