import { LearnFlowData, StudyActivityEntry } from "../types";
import {
	getTimeBlockDurationMinutes,
	isValidDateKey,
	toDateKey,
} from "./timeBlockHelpers";

export interface StudyStreakStats {
	currentStreak: number;
	longestStreak: number;
	totalActiveDays: number;
	studiedToday: boolean;
}

export type HeatmapLevel = 0 | 1 | 2 | 3 | 4;

export interface HeatmapDay {
	date: string;
	completedItems: number;
	minutes: number;
	level: HeatmapLevel;
	isToday: boolean;
	isFuture: boolean;
	tooltip: string;
}

export interface DailyBarStat {
	date: string;
	dayLabel: string;
	completedItems: number;
	minutes: number;
	isToday: boolean;
}

function parseDateKeyLocal(dateKey: string): Date {
	const [year, month, day] = dateKey.split("-").map(Number);
	return new Date(year, month - 1, day, 12, 0, 0, 0);
}

function addLocalDays(date: Date, delta: number): Date {
	return new Date(
		date.getFullYear(),
		date.getMonth(),
		date.getDate() + delta,
		12,
		0,
		0,
		0
	);
}

function diffDaysLocal(earlier: Date, later: Date): number {
	const msPerDay = 24 * 60 * 60 * 1000;
	const a = Date.UTC(earlier.getFullYear(), earlier.getMonth(), earlier.getDate());
	const b = Date.UTC(later.getFullYear(), later.getMonth(), later.getDate());
	return Math.round((b - a) / msPerDay);
}

function hasActivity(entry: StudyActivityEntry | undefined): boolean {
	return Boolean(entry && (entry.completedItems > 0 || entry.minutes > 0));
}

function formatActivityTooltip(
	date: string,
	completedItems: number,
	minutes: number
): string {
	if (completedItems === 0 && minutes === 0) {
		return `${date}: No study activity`;
	}
	const itemWord = completedItems === 1 ? "activity" : "activities";
	if (minutes > 0) {
		return `${date}: ${completedItems} ${itemWord} (${minutes}m)`;
	}
	return `${date}: ${completedItems} ${itemWord}`;
}

function getIntensityLevel(entry: StudyActivityEntry | undefined): HeatmapLevel {
	if (!entry || (entry.completedItems <= 0 && entry.minutes <= 0)) {
		return 0;
	}
	const score = entry.completedItems + entry.minutes / 30;
	if (score >= 6) return 4;
	if (score >= 4) return 3;
	if (score >= 2) return 2;
	return 1;
}

export function normalizeStudyActivityLog(
	raw: unknown
): Record<string, StudyActivityEntry> {
	const normalized: Record<string, StudyActivityEntry> = {};
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return normalized;
	}

	for (const [dateKey, value] of Object.entries(raw as Record<string, unknown>)) {
		if (!isValidDateKey(dateKey) || !value || typeof value !== "object") {
			continue;
		}
		const rec = value as Record<string, unknown>;
		const items = Number(rec.completedItems);
		const mins = Number(rec.minutes);
		const safeItems =
			Number.isFinite(items) && items > 0 ? Math.round(items) : 0;
		const safeMins = Number.isFinite(mins) && mins > 0 ? Math.round(mins) : 0;

		if (safeItems > 0 || safeMins > 0) {
			normalized[dateKey] = {
				completedItems: safeItems,
				minutes: safeMins,
			};
		}
	}

	return normalized;
}

export function recordStudyActivity(
	data: LearnFlowData,
	minutes = 0,
	count = 1,
	dateStr?: string
): void {
	const dateKey =
		dateStr && isValidDateKey(dateStr) ? dateStr : toDateKey(new Date());
	const safeMinutes =
		Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : 0;
	const safeCount = Number.isFinite(count) && count > 0 ? Math.round(count) : 0;

	if (safeMinutes === 0 && safeCount === 0) {
		return;
	}

	if (!data.studyActivityLog) {
		data.studyActivityLog = {};
	}

	const existing = data.studyActivityLog[dateKey] ?? {
		completedItems: 0,
		minutes: 0,
	};

	data.studyActivityLog[dateKey] = {
		completedItems: existing.completedItems + safeCount,
		minutes: existing.minutes + safeMinutes,
	};
}

export function getCombinedActivityMap(
	data: LearnFlowData
): Record<string, StudyActivityEntry> {
	const combined = normalizeStudyActivityLog(data.studyActivityLog);
	const blockTotals: Record<string, StudyActivityEntry> = {};

	for (const block of data.timeBlocks ?? []) {
		if (!block.completed || !isValidDateKey(block.date)) {
			continue;
		}
		const duration = getTimeBlockDurationMinutes(block.startTime, block.endTime);
		const existing = blockTotals[block.date] ?? {
			completedItems: 0,
			minutes: 0,
		};
		blockTotals[block.date] = {
			completedItems: existing.completedItems + 1,
			minutes: existing.minutes + Math.max(0, Math.round(duration)),
		};
	}

	for (const [dateKey, blockEntry] of Object.entries(blockTotals)) {
		const logged = combined[dateKey];
		if (!logged) {
			combined[dateKey] = blockEntry;
		} else {
			combined[dateKey] = {
				completedItems: Math.max(
					logged.completedItems,
					blockEntry.completedItems
				),
				minutes: Math.max(logged.minutes, blockEntry.minutes),
			};
		}
	}

	return combined;
}

export function calculateStudyStreaks(
	activityMap: Record<string, StudyActivityEntry>,
	todayDate: Date = new Date()
): StudyStreakStats {
	const activeKeys = Object.keys(activityMap)
		.filter((key) => isValidDateKey(key) && hasActivity(activityMap[key]))
		.sort();

	const totalActiveDays = activeKeys.length;
	const todayKey = toDateKey(todayDate);
	const studiedToday = hasActivity(activityMap[todayKey]);

	if (totalActiveDays === 0) {
		return {
			currentStreak: 0,
			longestStreak: 0,
			totalActiveDays: 0,
			studiedToday: false,
		};
	}

	// Longest streak across all sorted active dates
	let longestStreak = 1;
	let runningStreak = 1;
	for (let i = 1; i < activeKeys.length; i += 1) {
		const prevDate = parseDateKeyLocal(activeKeys[i - 1]);
		const currDate = parseDateKeyLocal(activeKeys[i]);
		if (diffDaysLocal(prevDate, currDate) === 1) {
			runningStreak += 1;
			if (runningStreak > longestStreak) {
				longestStreak = runningStreak;
			}
		} else {
			runningStreak = 1;
		}
	}

	// Current streak counting backwards from today (or yesterday if not studied yet today)
	let currentStreak = 0;
	let cursor = studiedToday
		? new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate(), 12)
		: addLocalDays(todayDate, -1);

	while (hasActivity(activityMap[toDateKey(cursor)])) {
		currentStreak += 1;
		cursor = addLocalDays(cursor, -1);
	}

	return {
		currentStreak,
		longestStreak,
		totalActiveDays,
		studiedToday,
	};
}

export function buildHeatmapDays(
	activityMap: Record<string, StudyActivityEntry>,
	weeks = 16,
	todayDate: Date = new Date()
): HeatmapDay[] {
	const safeWeeks = Math.max(4, Math.min(52, Math.floor(weeks)));
	const today = new Date(
		todayDate.getFullYear(),
		todayDate.getMonth(),
		todayDate.getDate(),
		12
	);
	const todayKey = toDateKey(today);

	// Align to Sunday of the current week so columns form full 7-row weeks ending this week.
	const startOfCurrentWeek = addLocalDays(today, -today.getDay());
	const gridStart = addLocalDays(startOfCurrentWeek, -(safeWeeks - 1) * 7);
	const totalCells = safeWeeks * 7;

	const days: HeatmapDay[] = [];
	for (let i = 0; i < totalCells; i += 1) {
		const cellDate = addLocalDays(gridStart, i);
		const dateKey = toDateKey(cellDate);
		const isFuture = diffDaysLocal(today, cellDate) > 0;
		const entry = isFuture ? undefined : activityMap[dateKey];
		const completedItems = entry?.completedItems ?? 0;
		const minutes = entry?.minutes ?? 0;

		days.push({
			date: dateKey,
			completedItems,
			minutes,
			level: isFuture ? 0 : getIntensityLevel(entry),
			isToday: dateKey === todayKey,
			isFuture,
			tooltip: isFuture
				? dateKey
				: formatActivityTooltip(dateKey, completedItems, minutes),
		});
	}

	return days;
}

export function buildLast7DaysStats(
	activityMap: Record<string, StudyActivityEntry>,
	todayDate: Date = new Date()
): DailyBarStat[] {
	const today = new Date(
		todayDate.getFullYear(),
		todayDate.getMonth(),
		todayDate.getDate(),
		12
	);
	const todayKey = toDateKey(today);

	const stats: DailyBarStat[] = [];
	for (let offset = -6; offset <= 0; offset += 1) {
		const day = addLocalDays(today, offset);
		const dateKey = toDateKey(day);
		const entry = activityMap[dateKey];

		stats.push({
			date: dateKey,
			dayLabel: day.toLocaleDateString(undefined, { weekday: "short" }),
			completedItems: entry?.completedItems ?? 0,
			minutes: entry?.minutes ?? 0,
			isToday: dateKey === todayKey,
		});
	}

	return stats;
}

export interface MonSunWeeklyStats {
	days: DailyBarStat[];
	totalMinutes: number;
	totalHours: number;
}

/**
 * Returns the current Monday–Sunday calendar week's study activity plus totals.
 */
export function buildMonSunWeeklyStats(
	activityMap: Record<string, StudyActivityEntry>,
	todayDate: Date = new Date()
): MonSunWeeklyStats {
	const today = new Date(
		todayDate.getFullYear(),
		todayDate.getMonth(),
		todayDate.getDate(),
		12
	);
	const todayKey = toDateKey(today);
	// Convert JS Sunday=0..Saturday=6 into Monday=0..Sunday=6 offset
	const daysSinceMonday = (today.getDay() + 6) % 7;
	const monday = addLocalDays(today, -daysSinceMonday);

	const days: DailyBarStat[] = [];
	let totalMinutes = 0;
	for (let i = 0; i < 7; i += 1) {
		const day = addLocalDays(monday, i);
		const dateKey = toDateKey(day);
		const entry = activityMap[dateKey];
		const completedItems = entry?.completedItems ?? 0;
		const minutes = entry?.minutes ?? 0;
		totalMinutes += minutes;

		days.push({
			date: dateKey,
			dayLabel: day.toLocaleDateString(undefined, { weekday: "short" }),
			completedItems,
			minutes,
			isToday: dateKey === todayKey,
		});
	}

	return {
		days,
		totalMinutes,
		totalHours: Math.round((totalMinutes / 60) * 10) / 10,
	};
}

export function getTotalLoggedHours(
	activityMap: Record<string, StudyActivityEntry>
): number {
	let totalMinutes = 0;
	for (const entry of Object.values(activityMap)) {
		if (Number.isFinite(entry.minutes) && entry.minutes > 0) {
			totalMinutes += entry.minutes;
		}
	}
	return Math.round((totalMinutes / 60) * 10) / 10;
}

const STREAK_MILESTONES = [7, 14, 21, 30, 60, 90, 100, 180, 365];

export function getNextStreakMilestone(currentStreak: number): {
	target: number;
	daysRemaining: number;
} {
	const safeStreak = Math.max(0, Math.floor(currentStreak));
	for (const milestone of STREAK_MILESTONES) {
		if (safeStreak < milestone) {
			return {
				target: milestone,
				daysRemaining: milestone - safeStreak,
			};
		}
	}
	const nextHundred = Math.ceil((safeStreak + 1) / 100) * 100;
	return {
		target: nextHundred,
		daysRemaining: nextHundred - safeStreak,
	};
}
