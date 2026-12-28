import {
	DurationUnit,
	GoalInput,
	GoalStatus,
	KnowledgeLevel,
	LearningGoal,
} from "../types";

const VALID_LEVELS: KnowledgeLevel[] = ["Beginner", "Intermediate", "Advanced"];
const VALID_UNITS: DurationUnit[] = ["days", "weeks"];
const VALID_STATUSES: GoalStatus[] = ["Active", "Inactive"];

export function generateGoalId(): string {
	const randomPart = Math.random().toString(36).slice(2, 8);
	return `goal_${Date.now()}_${randomPart}`;
}

export function validateGoalInput(input: GoalInput): string | null {
	if (!input.name.trim()) {
		return "Please enter a goal name.";
	}
	if (input.name.trim().length > 120) {
		return "Goal name must be 120 characters or fewer.";
	}
	if (!Number.isInteger(input.durationValue) || input.durationValue < 1) {
		return "Target duration must be a whole number of at least 1.";
	}
	if (input.durationValue > 500) {
		return "Target duration must be 500 or fewer.";
	}
	if (
		Number.isNaN(input.dailyHours) ||
		input.dailyHours <= 0 ||
		input.dailyHours > 16
	) {
		return "Daily study hours must be greater than 0 and at most 16.";
	}
	return null;
}

export function normalizeGoal(raw: Partial<LearningGoal>): LearningGoal {
	const now = new Date().toISOString();
	const knowledgeLevel = VALID_LEVELS.includes(
		raw.knowledgeLevel as KnowledgeLevel
	)
		? (raw.knowledgeLevel as KnowledgeLevel)
		: "Beginner";
	const durationUnit = VALID_UNITS.includes(raw.durationUnit as DurationUnit)
		? (raw.durationUnit as DurationUnit)
		: "weeks";
	const status = VALID_STATUSES.includes(raw.status as GoalStatus)
		? (raw.status as GoalStatus)
		: "Active";

	const durationValue =
		typeof raw.durationValue === "number" && raw.durationValue >= 1
			? Math.round(raw.durationValue)
			: 4;
	const dailyHours =
		typeof raw.dailyHours === "number" &&
		raw.dailyHours > 0 &&
		raw.dailyHours <= 16
			? Math.round(raw.dailyHours * 100) / 100
			: 2;

	return {
		id: typeof raw.id === "string" && raw.id.trim() ? raw.id : generateGoalId(),
		name: typeof raw.name === "string" ? raw.name.trim() : "Untitled Goal",
		description: typeof raw.description === "string" ? raw.description.trim() : "",
		knowledgeLevel,
		durationValue,
		durationUnit,
		dailyHours,
		status,
		createdAt: typeof raw.createdAt === "string" ? raw.createdAt : now,
		updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : now,
	};
}

export function createGoalRecord(
	input: GoalInput,
	nowIso = new Date().toISOString()
): LearningGoal {
	return {
		id: generateGoalId(),
		name: input.name.trim(),
		description: input.description.trim(),
		knowledgeLevel: input.knowledgeLevel,
		durationValue: Math.round(input.durationValue),
		durationUnit: input.durationUnit,
		dailyHours: Math.round(input.dailyHours * 100) / 100,
		status: input.status,
		createdAt: nowIso,
		updatedAt: nowIso,
	};
}

export function updateGoalRecord(
	existing: LearningGoal,
	input: GoalInput,
	nowIso = new Date().toISOString()
): LearningGoal {
	return {
		...existing,
		name: input.name.trim(),
		description: input.description.trim(),
		knowledgeLevel: input.knowledgeLevel,
		durationValue: Math.round(input.durationValue),
		durationUnit: input.durationUnit,
		dailyHours: Math.round(input.dailyHours * 100) / 100,
		status: input.status,
		updatedAt: nowIso,
	};
}

export function deleteGoalRecord(
	goals: LearningGoal[],
	goalId: string
): LearningGoal[] {
	return goals.filter((goal) => goal.id !== goalId);
}

export interface GoalStats {
	total: number;
	active: number;
	inactive: number;
	totalActiveDailyHours: number;
}

export function getGoalStats(goals: LearningGoal[]): GoalStats {
	let active = 0;
	let inactive = 0;
	let totalActiveDailyHours = 0;

	for (const goal of goals) {
		if (goal.status === "Active") {
			active += 1;
			totalActiveDailyHours += goal.dailyHours;
		} else {
			inactive += 1;
		}
	}

	return {
		total: goals.length,
		active,
		inactive,
		totalActiveDailyHours: Math.round(totalActiveDailyHours * 100) / 100,
	};
}

export function formatDuration(value: number, unit: DurationUnit): string {
	const singular = unit === "days" ? "day" : "week";
	return `${value} ${value === 1 ? singular : unit}`;
}

export function formatDailyHours(hours: number): string {
	return `${hours} ${hours === 1 ? "hr" : "hrs"}/day`;
}
