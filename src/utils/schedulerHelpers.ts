import {
	LearnFlowData,
	LearningGoal,
	LearningPlan,
	LearningTopic,
	TimeBlock,
} from "../types";
import { getTopicStatus } from "./progressHelpers";
import {
	getTimeBlockDurationMinutes,
	isValidDateKey,
	parseTimeToMinutes,
	toDateKey,
	validateTimeBlockInput,
} from "./timeBlockHelpers";

export interface ScheduledTopicItem {
	dateKey: string;
	goalId: string;
	goalName: string;
	moduleTitle: string;
	topicId: string;
	topicTitle: string;
	hours: number;
	isPinned: boolean;
	topic: LearningTopic;
}

export interface CascadingScheduleResult {
	byDate: Record<string, ScheduledTopicItem[]>;
	allItems: ScheduledTopicItem[];
	projectedEndByGoal: Record<string, string | null>;
}

const EPSILON = 0.001;
const MAX_SCHEDULE_HORIZON_DAYS = 730; // 2 years safety cap

function roundOneDecimal(value: number): number {
	return Math.round(value * 10) / 10;
}

function parseDateKeyLocal(dateKey: string): Date {
	const [year, month, day] = dateKey.split("-").map(Number);
	return new Date(year, month - 1, day, 12, 0, 0, 0);
}

export function addDaysToDateKey(dateKey: string, delta: number): string {
	const date = parseDateKeyLocal(dateKey);
	date.setDate(date.getDate() + delta);
	return toDateKey(date);
}

function formatMinutesAsTime(totalMinutes: number): string {
	const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
	const h = String(Math.floor(clamped / 60)).padStart(2, "0");
	const m = String(clamped % 60).padStart(2, "0");
	return `${h}:${m}`;
}

export function normalizeOffDays(raw: unknown): string[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const set = new Set<string>();
	for (const item of raw) {
		if (typeof item === "string") {
			const trimmed = item.trim();
			if (isValidDateKey(trimmed)) {
				set.add(trimmed);
			}
		}
	}
	return [...set].sort();
}

export function normalizeDailyCapacityOverrides(
	raw: unknown
): Record<string, number> {
	const result: Record<string, number> = {};
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return result;
	}
	for (const [dateKey, value] of Object.entries(raw as Record<string, unknown>)) {
		if (!isValidDateKey(dateKey)) {
			continue;
		}
		const num = Number(value);
		if (Number.isFinite(num) && num >= 0 && num <= 24) {
			result[dateKey] = roundOneDecimal(num);
		}
	}
	return result;
}

export function isOffDayDate(data: LearnFlowData, dateKey: string): boolean {
	return (data.offDays ?? []).includes(dateKey);
}

export function getNextAvailableDate(
	dateKey: string,
	offDays: Set<string>,
	direction: 1 | -1 = 1
): string {
	let candidate = dateKey;
	for (let i = 0; i < MAX_SCHEDULE_HORIZON_DAYS; i += 1) {
		if (!offDays.has(candidate)) {
			return candidate;
		}
		candidate = addDaysToDateKey(candidate, direction);
	}
	return dateKey;
}

export function getEffectiveDailyCapacity(
	data: LearnFlowData,
	goal: LearningGoal,
	dateKey: string
): number {
	const offDays = new Set(data.offDays ?? []);
	if (offDays.has(dateKey)) {
		return 0;
	}
	const override = data.dailyCapacityOverrides?.[dateKey];
	if (override !== undefined && Number.isFinite(override) && override >= 0) {
		return override;
	}
	const base = Number(goal.dailyHours);
	return Number.isFinite(base) && base > 0 ? base : 0;
}

export function getTotalEffectiveCapacityForDate(
	data: LearnFlowData,
	dateKey: string
): { isOffDay: boolean; hasOverride: boolean; hours: number; defaultHours: number } {
	const isOffDay = isOffDayDate(data, dateKey);
	const override = data.dailyCapacityOverrides?.[dateKey];
	const hasOverride = override !== undefined && Number.isFinite(override);
	const activeGoals = (data.goals ?? []).filter((g) => g.status === "Active");
	const defaultHours = roundOneDecimal(
		activeGoals.reduce((max, g) => Math.max(max, Number(g.dailyHours) || 0), 0) ||
			Number(data.settings?.defaultDailyHours) ||
			2
	);
	if (isOffDay) {
		return { isOffDay: true, hasOverride, hours: 0, defaultHours };
	}
	return {
		isOffDay: false,
		hasOverride,
		hours: hasOverride ? roundOneDecimal(override) : defaultHours,
		defaultHours,
	};
}

interface PlanTopicEntry {
	moduleTitle: string;
	orderIndex: number;
	topic: LearningTopic;
}

function sortTopicsByPrerequisites(plan: LearningPlan): PlanTopicEntry[] {
	const entries: PlanTopicEntry[] = [];
	const byId = new Map<string, PlanTopicEntry>();
	let index = 0;

	for (const mod of plan.modules) {
		for (const topic of mod.topics) {
			const entry: PlanTopicEntry = {
				moduleTitle: mod.title,
				orderIndex: index,
				topic,
			};
			entries.push(entry);
			byId.set(topic.id, entry);
			index += 1;
		}
	}

	const visited = new Set<string>();
	const visiting = new Set<string>();
	const sorted: PlanTopicEntry[] = [];

	const visit = (entry: PlanTopicEntry): void => {
		const id = entry.topic.id;
		if (visited.has(id) || visiting.has(id)) {
			return;
		}
		visiting.add(id);
		const prereqs = (entry.topic.prerequisites ?? [])
			.map((pid) => byId.get(pid))
			.filter((item): item is PlanTopicEntry => Boolean(item))
			.sort((a, b) => a.orderIndex - b.orderIndex);

		for (const prereq of prereqs) {
			visit(prereq);
		}
		visiting.delete(id);
		visited.add(id);
		sorted.push(entry);
	};

	for (const entry of entries) {
		visit(entry);
	}

	return sorted;
}

/**
 * Deterministic, prerequisite-aware Auto-Cascade (Ripple) Rescheduling Engine.
 * Skips completed topics, respects off-days (0h), daily capacity overrides
 * (pull-forward / push-out), and manually pinned topic dates (with backfill).
 */
export function buildCascadingSchedule(
	data: LearnFlowData,
	startDateStr?: string
): CascadingScheduleResult {
	const startKey =
		startDateStr && isValidDateKey(startDateStr)
			? startDateStr
			: toDateKey(new Date());
	const offDays = new Set(normalizeOffDays(data.offDays));

	const byDate: Record<string, ScheduledTopicItem[]> = {};
	const allItems: ScheduledTopicItem[] = [];
	const projectedEndByGoal: Record<string, string | null> = {};

	const pushItem = (item: ScheduledTopicItem): void => {
		allItems.push(item);
		if (!byDate[item.dateKey]) {
			byDate[item.dateKey] = [];
		}
		byDate[item.dateKey].push(item);
	};

	for (const goal of data.goals ?? []) {
		if (goal.status !== "Active") {
			continue;
		}
		const plan = data.plans?.[goal.id];
		if (!plan) {
			projectedEndByGoal[goal.id] = null;
			continue;
		}

		const baseDailyHours = Number(goal.dailyHours);
		if (!Number.isFinite(baseDailyHours) || baseDailyHours <= 0) {
			projectedEndByGoal[goal.id] = null;
			continue;
		}

		const orderedEntries = sortTopicsByPrerequisites(plan).filter(
			(entry) => getTopicStatus(entry.topic) !== "Completed"
		);

		if (orderedEntries.length === 0) {
			projectedEndByGoal[goal.id] = null;
			continue;
		}

		const usedHoursByDate: Record<string, number> = {};
		const scheduledEndByTopic: Record<string, string> = {};
		let latestDateForGoal: string | null = null;

		const trackLatest = (dateKey: string): void => {
			if (!latestDateForGoal || dateKey > latestDateForGoal) {
				latestDateForGoal = dateKey;
			}
		};

		const capacityFor = (dateKey: string): number =>
			getEffectiveDailyCapacity(data, goal, dateKey);

		const remainingFor = (dateKey: string): number =>
			Math.max(0, roundOneDecimal(capacityFor(dateKey) - (usedHoursByDate[dateKey] ?? 0)));

		// Pass 1: Reserve capacity for manually pinned topics on their pinned dates
		for (const entry of orderedEntries) {
			const pinned = entry.topic.pinnedDate;
			if (!pinned || !isValidDateKey(pinned)) {
				continue;
			}
			const topicHours = Number(entry.topic.estimatedHours);
			if (!Number.isFinite(topicHours) || topicHours <= 0) {
				continue;
			}
			const targetDate = getNextAvailableDate(pinned, offDays, 1);
			usedHoursByDate[targetDate] = roundOneDecimal(
				(usedHoursByDate[targetDate] ?? 0) + topicHours
			);
			scheduledEndByTopic[entry.topic.id] = targetDate;
			trackLatest(targetDate);
			pushItem({
				dateKey: targetDate,
				goalId: goal.id,
				goalName: goal.name,
				moduleTitle: entry.moduleTitle,
				topicId: entry.topic.id,
				topicTitle: entry.topic.title,
				hours: roundOneDecimal(topicHours),
				isPinned: true,
				topic: entry.topic,
			});
		}

		// Pass 2: Cascade unpinned topics around pinned dates, backfilling freed capacity
		for (const entry of orderedEntries) {
			if (entry.topic.pinnedDate && isValidDateKey(entry.topic.pinnedDate)) {
				continue;
			}
			let remainingTopicHours = Number(entry.topic.estimatedHours);
			if (!Number.isFinite(remainingTopicHours) || remainingTopicHours <= 0) {
				continue;
			}

			// Respect prerequisite completion dates (dependent topics start on/after prerequisite date)
			let cursorKey = startKey;
			for (const prereqId of entry.topic.prerequisites ?? []) {
				const prereqEnd = scheduledEndByTopic[prereqId];
				if (prereqEnd && prereqEnd > cursorKey) {
					cursorKey = prereqEnd;
				}
			}

			let guard = 0;
			let lastAllocatedDate = cursorKey;

			while (remainingTopicHours > EPSILON && guard < MAX_SCHEDULE_HORIZON_DAYS) {
				guard += 1;
				if (offDays.has(cursorKey)) {
					cursorKey = addDaysToDateKey(cursorKey, 1);
					continue;
				}
				const available = remainingFor(cursorKey);
				if (available <= EPSILON) {
					cursorKey = addDaysToDateKey(cursorKey, 1);
					continue;
				}

				const allocated = roundOneDecimal(Math.min(remainingTopicHours, available));
				usedHoursByDate[cursorKey] = roundOneDecimal(
					(usedHoursByDate[cursorKey] ?? 0) + allocated
				);
				remainingTopicHours = Math.max(
					0,
					roundOneDecimal(remainingTopicHours - allocated)
				);
				lastAllocatedDate = cursorKey;
				trackLatest(cursorKey);

				pushItem({
					dateKey: cursorKey,
					goalId: goal.id,
					goalName: goal.name,
					moduleTitle: entry.moduleTitle,
					topicId: entry.topic.id,
					topicTitle: entry.topic.title,
					hours: allocated,
					isPinned: false,
					topic: entry.topic,
				});

				if (remainingTopicHours > EPSILON) {
					cursorKey = addDaysToDateKey(cursorKey, 1);
				}
			}

			scheduledEndByTopic[entry.topic.id] = lastAllocatedDate;
		}

		projectedEndByGoal[goal.id] = latestDateForGoal;
	}

	return { byDate, allItems, projectedEndByGoal };
}

function shiftBlockDateSkippingOffDays(
	block: TimeBlock,
	allBlocks: TimeBlock[],
	startDateKey: string,
	offDays: Set<string>
): string | null {
	const duration = getTimeBlockDurationMinutes(block.startTime, block.endTime);
	if (duration <= 0) {
		return null;
	}
	let candidate = startDateKey;
	for (let i = 0; i < MAX_SCHEDULE_HORIZON_DAYS; i += 1) {
		if (!offDays.has(candidate)) {
			const error = validateTimeBlockInput(
				{
					goalId: block.goalId,
					topicId: block.topicId,
					date: candidate,
					startTime: block.startTime,
					endTime: block.endTime,
				},
				allBlocks,
				block.id
			);
			if (!error) {
				return candidate;
			}
			// Try finding a free hour slot on the same available day
			for (let hour = 6; hour <= 22; hour += 1) {
				const startMin = hour * 60;
				const endMin = startMin + duration;
				if (endMin > 23 * 60 + 59) break;
				const s = formatMinutesAsTime(startMin);
				const e = formatMinutesAsTime(endMin);
				const slotError = validateTimeBlockInput(
					{
						goalId: block.goalId,
						topicId: block.topicId,
						date: candidate,
						startTime: s,
						endTime: e,
					},
					allBlocks,
					block.id
				);
				if (!slotError) {
					block.startTime = s;
					block.endTime = e;
					return candidate;
				}
			}
		}
		candidate = addDaysToDateKey(candidate, 1);
	}
	return null;
}

export function toggleOffDay(
	data: LearnFlowData,
	dateStr: string
): { isOffDay: boolean; shiftedCount: number } {
	if (!isValidDateKey(dateStr)) {
		return { isOffDay: false, shiftedCount: 0 };
	}

	const offSet = new Set(normalizeOffDays(data.offDays));
	if (offSet.has(dateStr)) {
		offSet.delete(dateStr);
		data.offDays = [...offSet].sort();
		return { isOffDay: false, shiftedCount: 0 };
	}

	offSet.add(dateStr);
	data.offDays = [...offSet].sort();

	// Shift any pending time blocks on this off-day to the next non-off day
	let shiftedCount = 0;
	const pendingOnDay = (data.timeBlocks ?? [])
		.filter((b) => !b.completed && b.date === dateStr)
		.sort((a, b) => a.startTime.localeCompare(b.startTime));

	const nextDay = addDaysToDateKey(dateStr, 1);
	for (const block of pendingOnDay) {
		const targetDate = shiftBlockDateSkippingOffDays(
			block,
			data.timeBlocks,
			nextDay,
			offSet
		);
		if (targetDate) {
			block.date = targetDate;
			block.updatedAt = new Date().toISOString();
			shiftedCount += 1;
		}
	}

	return { isOffDay: true, shiftedCount };
}

export function setDailyCapacityOverride(
	data: LearnFlowData,
	dateStr: string,
	hours: number | null
): void {
	if (!isValidDateKey(dateStr)) {
		return;
	}
	if (!data.dailyCapacityOverrides) {
		data.dailyCapacityOverrides = {};
	}
	if (hours === null || !Number.isFinite(hours)) {
		delete data.dailyCapacityOverrides[dateStr];
		return;
	}
	data.dailyCapacityOverrides[dateStr] = roundOneDecimal(
		Math.max(0, Math.min(24, hours))
	);
}

export function pinTopicToDate(
	data: LearnFlowData,
	goalId: string,
	topicId: string,
	targetDateStr: string | null
): boolean {
	const plan = data.plans?.[goalId];
	if (!plan) {
		return false;
	}
	const topic = plan.modules
		.flatMap((mod) => mod.topics)
		.find((item) => item.id === topicId);
	if (!topic) {
		return false;
	}
	if (!targetDateStr) {
		delete topic.pinnedDate;
		return true;
	}
	if (!isValidDateKey(targetDateStr)) {
		return false;
	}
	topic.pinnedDate = targetDateStr;
	return true;
}

export function moveTimeBlock(
	data: LearnFlowData,
	blockId: string,
	targetDateStr: string,
	newStartTime?: string,
	newEndTime?: string
): { ok: boolean; error?: string } {
	const block = (data.timeBlocks ?? []).find((b) => b.id === blockId);
	if (!block) {
		return { ok: false, error: "Time block not found." };
	}
	if (!isValidDateKey(targetDateStr)) {
		return { ok: false, error: "Invalid target date." };
	}

	let nextStart = block.startTime;
	let nextEnd = block.endTime;
	const originalDuration = getTimeBlockDurationMinutes(
		block.startTime,
		block.endTime
	);

	if (newStartTime) {
		const parsedStart = parseTimeToMinutes(newStartTime);
		if (parsedStart === null) {
			return { ok: false, error: "Invalid start time." };
		}
		nextStart = newStartTime;
		if (newEndTime) {
			nextEnd = newEndTime;
		} else {
			const duration = originalDuration > 0 ? originalDuration : 60;
			const computedEnd = Math.min(parsedStart + duration, 23 * 60 + 59);
			if (computedEnd <= parsedStart) {
				return { ok: false, error: "Not enough time left in the day for this block." };
			}
			nextEnd = formatMinutesAsTime(computedEnd);
		}
	}

	const validationError = validateTimeBlockInput(
		{
			goalId: block.goalId,
			topicId: block.topicId,
			date: targetDateStr,
			startTime: nextStart,
			endTime: nextEnd,
		},
		data.timeBlocks,
		block.id
	);
	if (validationError) {
		return { ok: false, error: validationError };
	}

	block.date = targetDateStr;
	block.startTime = nextStart;
	block.endTime = nextEnd;
	block.updatedAt = new Date().toISOString();
	return { ok: true };
}

export function postponeTimeBlockToTomorrow(
	data: LearnFlowData,
	blockId: string
): { ok: boolean; newDate?: string; error?: string } {
	const block = (data.timeBlocks ?? []).find((b) => b.id === blockId);
	if (!block) {
		return { ok: false, error: "Time block not found." };
	}
	if (block.completed) {
		return { ok: false, error: "Completed sessions cannot be postponed." };
	}
	const offDays = new Set(normalizeOffDays(data.offDays));
	const startCandidate = addDaysToDateKey(block.date, 1);
	const newDate = shiftBlockDateSkippingOffDays(
		block,
		data.timeBlocks,
		startCandidate,
		offDays
	);
	if (!newDate) {
		return { ok: false, error: "Could not find an available slot to postpone." };
	}
	block.date = newDate;
	block.updatedAt = new Date().toISOString();
	return { ok: true, newDate };
}

export function shiftPendingTimeBlocks(
	data: LearnFlowData,
	fromDateStr: string,
	daysDelta: number
): { shiftedCount: number; skippedCount: number } {
	if (!isValidDateKey(fromDateStr) || !Number.isFinite(daysDelta) || daysDelta === 0) {
		return { shiftedCount: 0, skippedCount: 0 };
	}
	const offDays = new Set(normalizeOffDays(data.offDays));
	const delta = Math.round(daysDelta);

	// Process latest-first when shifting forward to reduce temporary overlap conflicts.
	const targets = (data.timeBlocks ?? [])
		.filter((b) => !b.completed && b.date >= fromDateStr)
		.sort((a, b) => {
			const cmp = a.date.localeCompare(b.date);
			if (cmp !== 0) return delta > 0 ? -cmp : cmp;
			return a.startTime.localeCompare(b.startTime);
		});

	let shiftedCount = 0;
	let skippedCount = 0;

	for (const block of targets) {
		const proposedDate = addDaysToDateKey(block.date, delta);
		const targetDate = shiftBlockDateSkippingOffDays(
			block,
			data.timeBlocks,
			proposedDate,
			offDays
		);
		if (targetDate) {
			block.date = targetDate;
			block.updatedAt = new Date().toISOString();
			shiftedCount += 1;
		} else {
			skippedCount += 1;
		}
	}

	return { shiftedCount, skippedCount };
}
