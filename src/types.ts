export type KnowledgeLevel = "Beginner" | "Intermediate" | "Advanced";
export type DurationUnit = "days" | "weeks";
export type GoalStatus = "Active" | "Inactive";

export type TopicImportance = "High" | "Medium" | "Low";
export type TopicDifficulty = "Beginner" | "Intermediate" | "Advanced";
export type TopicStatus = "Not Started" | "In Progress" | "Completed";

export interface LearningGoal {
	id: string;
	name: string;
	description: string;
	knowledgeLevel: KnowledgeLevel;
	durationValue: number;
	durationUnit: DurationUnit;
	dailyHours: number;
	status: GoalStatus;
	createdAt: string;
	updatedAt: string;
}

export interface GoalInput {
	name: string;
	description: string;
	knowledgeLevel: KnowledgeLevel;
	durationValue: number;
	durationUnit: DurationUnit;
	dailyHours: number;
	status: GoalStatus;
}

export interface LearningTopic {
	id: string;
	title: string;
	subtopics: string[];
	importance: TopicImportance;
	difficulty: TopicDifficulty;
	estimatedHours: number;
	activities: string[];
	prerequisites: string[];
	status?: TopicStatus;
	linkedNotes?: string[];
	completedSubtopics?: string[];
	completedActivities?: string[];
	pinnedDate?: string;
}

export interface LearningModule {
	id: string;
	order: number;
	title: string;
	description: string;
	topics: LearningTopic[];
}

export interface LearningPlan {
	goalId: string;
	model: string;
	generatedAt: string;
	summary: string;
	totalEstimatedHours: number;
	modules: LearningModule[];
}

export interface TimeBlock {
	id: string;
	goalId: string;
	topicId: string;
	date: string;
	startTime: string;
	endTime: string;
	completed: boolean;
	completedAt?: string;
	createdAt: string;
	updatedAt: string;
}

export interface TimeBlockInput {
	goalId: string;
	topicId: string;
	date: string;
	startTime: string;
	endTime: string;
}

export interface LearnFlowSettings {
	geminiApiKey: string;
	geminiModel: string;
	defaultDailyHours: number;
	preferredStudyStartTime: string;
	notesFolder: string;
}

export interface StudyActivityEntry {
	completedItems: number;
	minutes: number;
}

export interface LearnFlowData {
	settings: LearnFlowSettings;
	goals: LearningGoal[];
	plans: Record<string, LearningPlan>;
	timeBlocks: TimeBlock[];
	studyActivityLog?: Record<string, StudyActivityEntry>;
	offDays?: string[];
	dailyCapacityOverrides?: Record<string, number>;
}

export const DEFAULT_SETTINGS: LearnFlowSettings = {
	geminiApiKey: "",
	geminiModel: "gemini-3.5-flash-lite",
	defaultDailyHours: 2,
	preferredStudyStartTime: "09:00",
	notesFolder: "LearnFlow Notes",
};

export const DEFAULT_DATA: LearnFlowData = {
	settings: { ...DEFAULT_SETTINGS },
	goals: [],
	plans: {},
	timeBlocks: [],
	studyActivityLog: {},
	offDays: [],
	dailyCapacityOverrides: {},
};
