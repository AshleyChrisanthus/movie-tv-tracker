import type { CanvasNode } from '../types';

export interface ParsedReleaseDate {
  year: number;
  month: number; // 0-based (0 = Jan, 11 = Dec)
  day: number;   // 1-based (1..31)
  iso: string;   // YYYY-MM-DD
  approximate?: boolean;
}

export interface CalendarMediaEntry {
  node: CanvasNode;
  date: ParsedReleaseDate;
}

export interface MonthBucket {
  year: number;
  month: number;
  monthName: string;
  shortMonthName: string;
  items: CalendarMediaEntry[];
}

export interface YearBucket {
  year: number;
  count: number;
  watchedCount: number;
  months: MonthBucket[];
}

export interface CalendarTimelineData {
  years: YearBucket[];
  undated: CanvasNode[];
  minYear: number | null;
  maxYear: number | null;
  totalDated: number;
  totalUndated: number;
}

export interface MonthCalendarCell {
  dateIso: string | null;
  day: number | null;
  isCurrentMonth: boolean;
  items: CalendarMediaEntry[];
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isMediaCanvasNode(node: CanvasNode): boolean {
  if (!node || !node.data) return false;
  if (node.type === 'groupNode' || node.type === 'noteNode') return false;
  return node.data.type !== 'group' && node.data.type !== 'note';
}

/**
 * Parse a node's releaseDate / year strictly without timezone shifting.
 * Returns null for group/note nodes or undated TBA entries.
 */
export function parseNodeReleaseDate(node: CanvasNode): ParsedReleaseDate | null {
  if (!isMediaCanvasNode(node)) return null;

  const rawDate = typeof node.data.releaseDate === 'string' ? node.data.releaseDate.trim() : '';

  const fullMatch = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (fullMatch) {
    const year = Number(fullMatch[1]);
    const month = Number(fullMatch[2]) - 1;
    const day = Number(fullMatch[3]);
    if (year >= 1900 && month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return {
        year,
        month,
        day,
        iso: `${year}-${pad2(month + 1)}-${pad2(day)}`
      };
    }
  }

  const monthMatch = rawDate.match(/^(\d{4})-(\d{2})$/);
  if (monthMatch) {
    const year = Number(monthMatch[1]);
    const month = Number(monthMatch[2]) - 1;
    if (year >= 1900 && month >= 0 && month <= 11) {
      return {
        year,
        month,
        day: 1,
        iso: `${year}-${pad2(month + 1)}-01`,
        approximate: true
      };
    }
  }

  const yearMatch = rawDate.match(/^(\d{4})$/);
  if (yearMatch) {
    const year = Number(yearMatch[1]);
    if (year >= 1900) {
      return { year, month: 0, day: 1, iso: `${year}-01-01`, approximate: true };
    }
  }

  const rawYear = node.data.year;
  const yearNum =
    typeof rawYear === 'number'
      ? rawYear
      : typeof rawYear === 'string' && /^\d{4}$/.test(rawYear.trim())
      ? Number(rawYear.trim())
      : NaN;

  if (Number.isFinite(yearNum) && yearNum >= 1900) {
    return {
      year: yearNum,
      month: 0,
      day: 1,
      iso: `${yearNum}-01-01`,
      approximate: true
    };
  }

  return null;
}

/**
 * Group media nodes chronologically by Year -> Month, separating undated TBA entries.
 */
export function groupCanvasNodesByYearAndMonth(nodes: CanvasNode[]): CalendarTimelineData {
  const datedEntries: CalendarMediaEntry[] = [];
  const undated: CanvasNode[] = [];

  for (const node of nodes) {
    if (!isMediaCanvasNode(node)) continue;
    const parsed = parseNodeReleaseDate(node);
    if (parsed) {
      datedEntries.push({ node, date: parsed });
    } else {
      undated.push(node);
    }
  }

  datedEntries.sort((a, b) => {
    if (a.date.iso !== b.date.iso) return a.date.iso.localeCompare(b.date.iso);
    return (a.node.data.title || '').localeCompare(b.node.data.title || '');
  });

  const yearMap = new Map<number, Map<number, CalendarMediaEntry[]>>();
  for (const entry of datedEntries) {
    let monthMap = yearMap.get(entry.date.year);
    if (!monthMap) {
      monthMap = new Map<number, CalendarMediaEntry[]>();
      yearMap.set(entry.date.year, monthMap);
    }
    let list = monthMap.get(entry.date.month);
    if (!list) {
      list = [];
      monthMap.set(entry.date.month, list);
    }
    list.push(entry);
  }

  const sortedYears = Array.from(yearMap.keys()).sort((a, b) => a - b);
  const years: YearBucket[] = sortedYears.map((year) => {
    const monthMap = yearMap.get(year)!;
    const sortedMonths = Array.from(monthMap.keys()).sort((a, b) => a - b);
    let count = 0;
    let watchedCount = 0;

    const months: MonthBucket[] = sortedMonths.map((month) => {
      const items = monthMap.get(month)!;
      count += items.length;
      for (const item of items) {
        const s = item.node.data.status;
        if (s === 'completed' || s === 'caught_up') watchedCount++;
      }
      return {
        year,
        month,
        monthName: MONTH_NAMES[month],
        shortMonthName: SHORT_MONTH_NAMES[month],
        items
      };
    });

    return { year, count, watchedCount, months };
  });

  return {
    years,
    undated,
    minYear: sortedYears.length > 0 ? sortedYears[0] : null,
    maxYear: sortedYears.length > 0 ? sortedYears[sortedYears.length - 1] : null,
    totalDated: datedEntries.length,
    totalUndated: undated.length
  };
}

/**
 * Build a Sun-Sat calendar grid (35 or 42 cells) for a given (year, month).
 */
export function buildMonthGrid(
  year: number,
  month: number,
  items: CalendarMediaEntry[]
): MonthCalendarCell[] {
  const firstWeekday = new Date(year, month, 1).getDay(); // 0 = Sun
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalSlots = firstWeekday + daysInMonth <= 35 ? 35 : 42;

  const byDay = new Map<number, CalendarMediaEntry[]>();
  for (const entry of items) {
    if (entry.date.year === year && entry.date.month === month) {
      const list = byDay.get(entry.date.day) || [];
      list.push(entry);
      byDay.set(entry.date.day, list);
    }
  }

  const cells: MonthCalendarCell[] = [];
  for (let slot = 0; slot < totalSlots; slot++) {
    const dayNum = slot - firstWeekday + 1;
    if (dayNum < 1 || dayNum > daysInMonth) {
      cells.push({
        dateIso: null,
        day: null,
        isCurrentMonth: false,
        items: []
      });
    } else {
      cells.push({
        dateIso: `${year}-${pad2(month + 1)}-${pad2(dayNum)}`,
        day: dayNum,
        isCurrentMonth: true,
        items: byDay.get(dayNum) || []
      });
    }
  }

  return cells;
}

/**
 * Choose the best initial (year, month) to show in Month Calendar mode:
 * picks the active release month closest to `todayIso`.
 */
export function findDefaultCalendarFocus(
  timeline: CalendarTimelineData,
  todayIso?: string
): { year: number; month: number } {
  const now = new Date();
  const fallbackYear = now.getFullYear();
  const fallbackMonth = now.getMonth();

  if (timeline.years.length === 0) {
    return { year: fallbackYear, month: fallbackMonth };
  }

  const refDate = todayIso && /^\d{4}-\d{2}-\d{2}/.test(todayIso)
    ? new Date(
        Number(todayIso.slice(0, 4)),
        Number(todayIso.slice(5, 7)) - 1,
        Number(todayIso.slice(8, 10))
      )
    : now;
  const refMs = refDate.getTime();

  let bestYear = timeline.years[0].year;
  let bestMonth = timeline.years[0].months[0].month;
  let bestDist = Infinity;

  for (const y of timeline.years) {
    for (const m of y.months) {
      const mDate = new Date(y.year, m.month, 15).getTime();
      const dist = Math.abs(mDate - refMs);
      if (dist < bestDist) {
        bestDist = dist;
        bestYear = y.year;
        bestMonth = m.month;
      }
    }
  }

  return { year: bestYear, month: bestMonth };
}

export { MONTH_NAMES, SHORT_MONTH_NAMES };
