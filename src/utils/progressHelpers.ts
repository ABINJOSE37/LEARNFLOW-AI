import {
	LearningGoal,
	LearningPlan,
	LearningTopic,
	TimeBlock,
	TopicStatus,
} from "../types";
import {
	getTimeBlockDurationMinutes,
	getWeekDateKeys,
	minutesToHours,
} from "./timeBlockHelpers";

export interface GoalProgressSummary {
	goalId: string;
	goalName: string;
	hasPlan: boolean;
	totalTopics: number;
	completedTopics: number;
	inProgressTopics: number;
	notStartedTopics: number;
	percentage: number;
}

export interface ActivitySummary {
	totalSessions: number;
	completedSessions: number;
	allocatedHours: number;
	completedHours: number;
	topicsWorkedOnCount: number;
}

export interface OverallProgressSummary {
	activeGoalsCount: number;
	totalTopics: number;
	completedTopics: number;
	inProgressTopics: number;
	notStartedTopics: number;
	overallPercentage: number;
	goalProgressList: GoalProgressSummary[];
	todayActivity: ActivitySummary;
	weeklyActivity: ActivitySummary;
}

export function getTopicStatus(topic: LearningTopic): TopicStatus {
	return topic.status ?? "Not Started";
}

export function getGoalProgressSummary(
	goal: LearningGoal,
	plan?: LearningPlan
): GoalProgressSummary {
	const topics = plan ? plan.modules.flatMap((m) => m.topics) : [];
	let completedTopics = 0;
	let inProgressTopics = 0;
	let notStartedTopics = 0;

	for (const topic of topics) {
		const status = getTopicStatus(topic);
		if (status === "Completed") {
			completedTopics += 1;
		} else if (status === "In Progress") {
			inProgressTopics += 1;
		} else {
			notStartedTopics += 1;
		}
	}

	const totalTopics = topics.length;
	const percentage =
		totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;

	return {
		goalId: goal.id,
		goalName: goal.name,
		hasPlan: Boolean(plan),
		totalTopics,
		completedTopics,
		inProgressTopics,
		notStartedTopics,
		percentage,
	};
}

export function summarizeTimeBlocks(blocks: TimeBlock[]): ActivitySummary {
	let completedSessions = 0;
	let allocatedMinutes = 0;
	let completedMinutes = 0;
	const workedTopicKeys = new Set<string>();

	for (const block of blocks) {
		const duration = getTimeBlockDurationMinutes(
			block.startTime,
			block.endTime
		);
		allocatedMinutes += duration;
		if (block.completed) {
			completedSessions += 1;
			completedMinutes += duration;
		}
		workedTopicKeys.add(`${block.goalId}::${block.topicId}`);
	}

	return {
		totalSessions: blocks.length,
		completedSessions,
		allocatedHours: minutesToHours(allocatedMinutes),
		completedHours: minutesToHours(completedMinutes),
		topicsWorkedOnCount: workedTopicKeys.size,
	};
}

export function getOverallProgressSummary(
	goals: LearningGoal[],
	plans: Record<string, LearningPlan>,
	timeBlocks: TimeBlock[],
	todayKey: string,
	referenceDate = new Date()
): OverallProgressSummary {
	const activeGoals = goals.filter((g) => g.status === "Active");
	const goalProgressList = activeGoals.map((goal) =>
		getGoalProgressSummary(goal, plans[goal.id])
	);

	let totalTopics = 0;
	let completedTopics = 0;
	let inProgressTopics = 0;
	let notStartedTopics = 0;

	for (const gp of goalProgressList) {
		totalTopics += gp.totalTopics;
		completedTopics += gp.completedTopics;
		inProgressTopics += gp.inProgressTopics;
		notStartedTopics += gp.notStartedTopics;
	}

	const overallPercentage =
		totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;

	const todayBlocks = timeBlocks.filter((b) => b.date === todayKey);
	const weekKeys = new Set(getWeekDateKeys(referenceDate));
	const weeklyBlocks = timeBlocks.filter((b) => weekKeys.has(b.date));

	return {
		activeGoalsCount: activeGoals.length,
		totalTopics,
		completedTopics,
		inProgressTopics,
		notStartedTopics,
		overallPercentage,
		goalProgressList,
		todayActivity: summarizeTimeBlocks(todayBlocks),
		weeklyActivity: summarizeTimeBlocks(weeklyBlocks),
	};
}
