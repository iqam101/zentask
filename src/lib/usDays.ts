/** Days Americans notice, worked out for any year: what a post can greet or lean on. Dates are YYYY-MM-DD. */
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
/** The nth weekday (0 = Sunday) of a month; n = -1 is the last one. */
function nth(y: number, m: number, weekday: number, n: number) {
  if (n < 0) {
    const last = new Date(Date.UTC(y, m, 0));
    return iso(y, m, last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7));
  }
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return iso(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
}
const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export function usDays(y: number): Record<string, string> {
  const thanks = nth(y, 11, 4, 4);
  return {
    [iso(y, 1, 1)]: "New Year's Day", [nth(y, 1, 1, 3)]: 'Martin Luther King Jr. Day', [iso(y, 2, 2)]: 'Groundhog Day', [iso(y, 2, 14)]: "Valentine's Day",
    [nth(y, 2, 1, 3)]: "Presidents' Day", [iso(y, 3, 8)]: "International Women's Day", [iso(y, 3, 17)]: "St. Patrick's Day", [iso(y, 4, 15)]: 'Tax Day', [iso(y, 4, 22)]: 'Earth Day',
    [nth(y, 5, 0, 2)]: "Mother's Day", [nth(y, 5, 1, -1)]: 'Memorial Day', [nth(y, 6, 0, 3)]: "Father's Day", [iso(y, 6, 19)]: 'Juneteenth', [iso(y, 7, 4)]: 'Independence Day',
    [nth(y, 9, 1, 1)]: 'Labor Day', [nth(y, 10, 1, 2)]: "Columbus Day / Indigenous Peoples' Day", [iso(y, 10, 31)]: 'Halloween', [iso(y, 11, 11)]: 'Veterans Day',
    [thanks]: 'Thanksgiving', [plus(thanks, 1)]: 'Black Friday', [plus(thanks, 2)]: 'Small Business Saturday', [plus(thanks, 4)]: 'Cyber Monday',
    [iso(y, 12, 24)]: 'Christmas Eve', [iso(y, 12, 25)]: 'Christmas Day', [iso(y, 12, 31)]: "New Year's Eve",
  };
}
