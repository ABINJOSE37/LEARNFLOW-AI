import { TimeBlock, TimeBlockInput } from "../types";

export function generateTimeBlockId(): string {
	const randomPart = Math.random().toString(36).slice(2, 8);
	return `tb_${Date.now()}_${randomPart}`;
}

export function toDateKey(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${year}-${month}-${day}`;
}

export function isValidDateKey(dateKey: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
		return false;
	}
	const [year, month, day] = dateKey.split("-").map(Number);
	const parsed = new Date(year, month - 1, day);
	return (
		parsed.getFullYear() === year &&
		parsed.getMonth() === month - 1 &&
		parsed.getDate() === day
	);
}

export function parseTimeToMinutes(time: string): number | null {
	if (!/^\d{2}:\d{2}$/.test(time)) {
		return null;
	}
	const [hours, minutes] = time.split(":").map(Number);
	if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
		return null;
	}
	return hours * 60 + minutes;
}

export function getTimeBlockDurationMinutes(
	startTime: string,
	endTime: string
): number {
	const start = parseTimeToMinutes(startTime);
	const end = parseTimeToMinutes(endTime);
	if (start === null || end === null || end <= start) {
		return 0;
	}
	return end - start;
}

export function formatDurationMinutes(minutes: number): string {
	if (minutes <= 0) {
		return "0m";
	}
	const hours = Math.floor(minutes / 60);
	const mins = minutes % 60;
	if (hours > 0 && mins > 0) {
		return `${hours}h ${mins}m`;
	}
	if (hours > 0) {
		return `${hours}h`;
	}
	return `${mins}m`;
}

export function minutesToHours(minutes: number): number {
	return Math.round((minutes / 60) * 10) / 10;
}

export function doTimeBlocksOverlap(
	a: Pick<TimeBlockInput, "date" | "startTime" | "endTime">,
	b: Pick<TimeBlockInput, "date" | "startTime" | "endTime">
): boolean {
	if (a.date !== b.date) {
		return false;
	}
	const aStart = parseTimeToMinutes(a.startTime);
	const aEnd = parseTimeToMinutes(a.endTime);
	const bStart = parseTimeToMinutes(b.startTime);
	const bEnd = parseTimeToMinutes(b.endTime);

	if (aStart === null || aEnd === null || bStart === null || bEnd === null) {
		return false;
	}

	// Half-open interval overlap: adjacent blocks like 09:00-10:00 and 10:00-11:00 do NOT overlap.
	return aStart < bEnd && bStart < aEnd;
}

export function validateTimeBlockInput(
	input: TimeBlockInput,
	existingBlocks: TimeBlock[],
	excludeBlockId?: string
): string | null {
	if (!input.goalId.trim()) {
		return "Please select a learning goal.";
	}
	if (!input.topicId.trim()) {
		return "Please select a learning topic.";
	}
	if (!isValidDateKey(input.date)) {
		return "Please select a valid study date.";
	}

	const start = parseTimeToMinutes(input.startTime);
	const end = parseTimeToMinutes(input.endTime);
	if (start === null) {
		return "Please enter a valid start time (HH:MM).";
	}
	if (end === null) {
		return "Please enter a valid end time (HH:MM).";
	}
	if (end <= start) {
		return "End time must be later than start time.";
	}

	const overlapping = existingBlocks.find(
		(block) => block.id !== excludeBlockId && doTimeBlocksOverlap(input, block)
	);
	if (overlapping) {
		return `Time block overlaps with an existing session (${overlapping.startTime}–${overlapping.endTime}) on ${overlapping.date}.`;
	}

	return null;
}

export function createTimeBlockRecord(
	input: TimeBlockInput,
	nowIso = new Date().toISOString()
): TimeBlock {
	return {
		id: generateTimeBlockId(),
		goalId: input.goalId.trim(),
		topicId: input.topicId.trim(),
		date: input.date.trim(),
		startTime: input.startTime.trim(),
		endTime: input.endTime.trim(),
		completed: false,
		createdAt: nowIso,
		updatedAt: nowIso,
	};
}

export function updateTimeBlockRecord(
	existing: TimeBlock,
	input: TimeBlockInput,
	nowIso = new Date().toISOString()
): TimeBlock {
	return {
		...existing,
		goalId: input.goalId.trim(),
		topicId: input.topicId.trim(),
		date: input.date.trim(),
		startTime: input.startTime.trim(),
		endTime: input.endTime.trim(),
		updatedAt: nowIso,
	};
}

export function deleteTimeBlockRecord(
	blocks: TimeBlock[],
	blockId: string
): TimeBlock[] {
	return blocks.filter((block) => block.id !== blockId);
}

export function normalizeStoredTimeBlocks(raw: unknown): TimeBlock[] {
	if (!Array.isArray(raw)) {
		return [];
	}

	const now = new Date().toISOString();
	const result: TimeBlock[] = [];

	for (const item of raw) {
		if (!item || typeof item !== "object") {
			continue;
		}
		const rec = item as Partial<TimeBlock>;
		if (
			typeof rec.goalId !== "string" ||
			!rec.goalId.trim() ||
			typeof rec.topicId !== "string" ||
			!rec.topicId.trim() ||
			typeof rec.date !== "string" ||
			!isValidDateKey(rec.date) ||
			typeof rec.startTime !== "string" ||
			typeof rec.endTime !== "string"
		) {
			continue;
		}

		if (getTimeBlockDurationMinutes(rec.startTime, rec.endTime) <= 0) {
			continue;
		}

		result.push({
			id:
				typeof rec.id === "string" && rec.id.trim()
					? rec.id.trim()
					: generateTimeBlockId(),
			goalId: rec.goalId.trim(),
			topicId: rec.topicId.trim(),
			date: rec.date.trim(),
			startTime: rec.startTime.trim(),
			endTime: rec.endTime.trim(),
			completed: Boolean(rec.completed),
			completedAt:
				typeof rec.completedAt === "string" ? rec.completedAt : undefined,
			createdAt: typeof rec.createdAt === "string" ? rec.createdAt : now,
			updatedAt: typeof rec.updatedAt === "string" ? rec.updatedAt : now,
		});
	}

	return result;
}

export function sortTimeBlocks(blocks: TimeBlock[]): TimeBlock[] {
	return [...blocks].sort((a, b) => {
		if (a.date !== b.date) {
			return a.date.localeCompare(b.date);
		}
		if (a.startTime !== b.startTime) {
			return a.startTime.localeCompare(b.startTime);
		}
		return a.endTime.localeCompare(b.endTime);
	});
}

export function getTimeBlocksForDate(
	blocks: TimeBlock[],
	dateKey: string
): TimeBlock[] {
	return sortTimeBlocks(blocks.filter((block) => block.date === dateKey));
}

export function getWeekDateKeys(referenceDate: Date): string[] {
	const start = new Date(
		referenceDate.getFullYear(),
		referenceDate.getMonth(),
		referenceDate.getDate() - referenceDate.getDay()
	);
	const keys: string[] = [];
	for (let i = 0; i < 7; i += 1) {
		const day = new Date(
			start.getFullYear(),
			start.getMonth(),
			start.getDate() + i
		);
		keys.push(toDateKey(day));
	}
	return keys;
}

export function addOneHour(startTime: string): string {
	const minutes = parseTimeToMinutes(startTime);
	if (minutes === null) {
		return "10:00";
	}
	const next = Math.min(minutes + 60, 23 * 60 + 59);
	const h = String(Math.floor(next / 60)).padStart(2, "0");
	const m = String(next % 60).padStart(2, "0");
	return `${h}:${m}`;
}
