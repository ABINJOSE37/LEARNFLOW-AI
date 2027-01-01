import {
	LearningModule,
	LearningPlan,
	LearningTopic,
	TopicDifficulty,
	TopicImportance,
	TopicStatus,
} from "../types";

function normalizeImportance(value: unknown): TopicImportance {
	if (typeof value !== "string") {
		return "Medium";
	}
	const lower = value.trim().toLowerCase();
	if (lower === "high") return "High";
	if (lower === "low") return "Low";
	if (lower === "medium") return "Medium";
	return "Medium";
}

function normalizeDifficulty(value: unknown): TopicDifficulty {
	if (typeof value !== "string") {
		return "Beginner";
	}
	const lower = value.trim().toLowerCase();
	if (lower === "beginner") return "Beginner";
	if (lower === "intermediate") return "Intermediate";
	if (lower === "advanced") return "Advanced";
	return "Beginner";
}

function normalizeTopicStatus(value: unknown): TopicStatus {
	if (typeof value !== "string") {
		return "Not Started";
	}
	const lower = value.trim().toLowerCase();
	if (lower === "completed") return "Completed";
	if (lower === "in progress") return "In Progress";
	return "Not Started";
}

function normalizeUniqueStringList(value: unknown): string[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const seen = new Set<string>();
	for (const item of value) {
		if (typeof item === "string") {
			const trimmed = item.trim();
			if (trimmed) {
				seen.add(trimmed);
			}
		}
	}
	return [...seen];
}

function normalizeLinkedNotes(value: unknown): string[] {
	return normalizeUniqueStringList(value);
}

function normalizeStringList(value: unknown, fallback: string[]): string[] {
	if (!Array.isArray(value)) {
		return fallback;
	}
	const cleaned = value
		.filter((item): item is string => typeof item === "string")
		.map((item) => item.trim())
		.filter((item) => item.length > 0);
	return cleaned.length > 0 ? cleaned : fallback;
}

function roundHours(hours: number): number {
	return Math.round(hours * 10) / 10;
}

function stripMarkdownCodeFences(raw: string): string {
	const trimmed = raw.trim();
	const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
	return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function normalizeTopic(
	raw: unknown,
	moduleIndex: number,
	topicIndex: number
): LearningTopic | null {
	if (!raw || typeof raw !== "object") {
		return null;
	}
	const record = raw as Record<string, unknown>;
	const title = typeof record.title === "string" ? record.title.trim() : "";
	if (!title) {
		return null;
	}

	const rawHours = Number(record.estimatedHours);
	const estimatedHours =
		!Number.isNaN(rawHours) && rawHours > 0 && rawHours <= 200
			? roundHours(rawHours)
			: 1;

	return {
		id:
			typeof record.id === "string" && record.id.trim()
				? record.id.trim()
				: `topic_${moduleIndex + 1}_${topicIndex + 1}`,
		title,
		subtopics: normalizeStringList(record.subtopics, [
			`Core concepts of ${title}`,
		]),
		importance: normalizeImportance(record.importance),
		difficulty: normalizeDifficulty(record.difficulty),
		estimatedHours,
		activities: normalizeStringList(record.activities, [
			`Read documentation and study key concepts for ${title}`,
			`Practice hands-on exercises on ${title}`,
		]),
		prerequisites: normalizeStringList(record.prerequisites, []),
		status: normalizeTopicStatus(record.status),
		linkedNotes: normalizeLinkedNotes(record.linkedNotes),
		completedSubtopics: normalizeUniqueStringList(record.completedSubtopics),
		completedActivities: normalizeUniqueStringList(record.completedActivities),
		pinnedDate:
			typeof record.pinnedDate === "string" &&
			/^\d{4}-\d{2}-\d{2}$/.test(record.pinnedDate.trim())
				? record.pinnedDate.trim()
				: undefined,
	};
}

function normalizeModule(
	raw: unknown,
	moduleIndex: number
): LearningModule | null {
	if (!raw || typeof raw !== "object") {
		return null;
	}
	const record = raw as Record<string, unknown>;
	const title = typeof record.title === "string" ? record.title.trim() : "";
	if (!title) {
		return null;
	}

	const rawTopics = Array.isArray(record.topics) ? record.topics : [];
	const topics: LearningTopic[] = [];
	rawTopics.forEach((rawTopic, topicIndex) => {
		const normalized = normalizeTopic(rawTopic, moduleIndex, topicIndex);
		if (normalized) {
			topics.push(normalized);
		}
	});

	if (topics.length === 0) {
		return null;
	}

	const description =
		typeof record.description === "string" && record.description.trim()
			? record.description.trim()
			: `Structured study module covering ${title}.`;

	return {
		id:
			typeof record.id === "string" && record.id.trim()
				? record.id.trim()
				: `mod_${moduleIndex + 1}`,
		order: moduleIndex + 1,
		title,
		description,
		topics,
	};
}

/** Resolve AI-provided prerequisite topic titles to stable topic IDs. */
function resolvePrerequisiteReferences(modules: LearningModule[]): void {
	const allTopics = modules.flatMap((module) => module.topics);
	const byTitle = new Map<string, LearningTopic>();
	for (const topic of allTopics) {
		const key = topic.title.trim().toLocaleLowerCase();
		if (!byTitle.has(key)) byTitle.set(key, topic);
	}
	const validIds = new Set(allTopics.map((topic) => topic.id));
	for (const topic of allTopics) {
		const resolved = topic.prerequisites
			.map((reference) => {
				if (validIds.has(reference)) return reference;
				return byTitle.get(reference.trim().toLocaleLowerCase())?.id ?? "";
			})
			.filter((id) => id && id !== topic.id);
		topic.prerequisites = [...new Set(resolved)];
	}
}

export function wouldCreatePrerequisiteCycle(
	plan: LearningPlan,
	topicId: string,
	proposedPrerequisiteIds: string[]
): boolean {
	const dependencies = new Map<string, string[]>();
	for (const topic of plan.modules.flatMap((module) => module.topics)) {
		dependencies.set(topic.id, topic.id === topicId ? proposedPrerequisiteIds : topic.prerequisites ?? []);
	}
	const visiting = new Set<string>();
	const visited = new Set<string>();
	const visit = (id: string): boolean => {
		if (visiting.has(id)) return true;
		if (visited.has(id)) return false;
		visiting.add(id);
		for (const dependency of dependencies.get(id) ?? []) {
			if (visit(dependency)) return true;
		}
		visiting.delete(id);
		visited.add(id);
		return false;
	};
	for (const id of dependencies.keys()) if (visit(id)) return true;
	return false;
}

export function parseAndValidatePlanJson(
	rawText: string,
	goalId: string,
	model: string,
	generatedAt = new Date().toISOString()
): LearningPlan {
	const cleaned = stripMarkdownCodeFences(rawText);
	if (!cleaned) {
		throw new Error("Gemini returned an empty response. Please try again.");
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(cleaned);
	} catch {
		throw new Error(
			"Gemini returned an invalid JSON response. Please try regenerating the plan."
		);
	}

	if (!parsed || typeof parsed !== "object") {
		throw new Error(
			"Gemini returned an unexpected response format. Please try again."
		);
	}

	const root = parsed as Record<string, unknown>;
	if (!Array.isArray(root.modules) || root.modules.length === 0) {
		throw new Error(
			"The generated learning plan did not include any modules. Please try again."
		);
	}

	const modules: LearningModule[] = [];
	root.modules.forEach((rawModule, idx) => {
		const normalized = normalizeModule(rawModule, idx);
		if (normalized) {
			modules.push(normalized);
		}
	});

	if (modules.length === 0) {
		throw new Error(
			"The generated learning plan had incomplete module or topic data. Please try again."
		);
	}

	resolvePrerequisiteReferences(modules);

	const totalEstimatedHours = roundHours(
		modules.reduce(
			(sum, mod) =>
				sum +
				mod.topics.reduce((topicSum, t) => topicSum + t.estimatedHours, 0),
			0
		)
	);

	const summary =
		typeof root.summary === "string" && root.summary.trim()
			? root.summary.trim()
			: `Personalised ${modules.length}-module learning plan.`;

	return {
		goalId,
		model,
		generatedAt,
		summary,
		totalEstimatedHours,
		modules,
	};
}

export function normalizeStoredPlans(
	rawPlans: unknown
): Record<string, LearningPlan> {
	if (!rawPlans || typeof rawPlans !== "object" || Array.isArray(rawPlans)) {
		return {};
	}

	const result: Record<string, LearningPlan> = {};
	for (const [goalId, rawPlan] of Object.entries(
		rawPlans as Record<string, unknown>
	)) {
		if (!rawPlan || typeof rawPlan !== "object") {
			continue;
		}
		const record = rawPlan as Record<string, unknown>;
		if (!Array.isArray(record.modules) || record.modules.length === 0) {
			continue;
		}
		const modules: LearningModule[] = [];
		record.modules.forEach((rawModule, idx) => {
			const mod = normalizeModule(rawModule, idx);
			if (mod) {
				modules.push(mod);
			}
		});
		if (modules.length === 0) {
			continue;
		}

		resolvePrerequisiteReferences(modules);

		const totalEstimatedHours = roundHours(
			modules.reduce(
				(sum, mod) =>
					sum +
					mod.topics.reduce(
						(topicSum, topic) => topicSum + topic.estimatedHours,
						0
					),
				0
			)
		);

		result[goalId] = {
			goalId:
				typeof record.goalId === "string" && record.goalId.trim()
					? record.goalId
					: goalId,
			model:
				typeof record.model === "string" && record.model.trim()
					? record.model
					: "gemini-3.5-flash-lite",
			generatedAt:
				typeof record.generatedAt === "string"
					? record.generatedAt
					: new Date().toISOString(),
			summary:
				typeof record.summary === "string" && record.summary.trim()
					? record.summary.trim()
					: `Personalised ${modules.length}-module learning plan.`,
			totalEstimatedHours,
			modules,
		};
	}

	return result;
}

export interface PlanStats {
	moduleCount: number;
	topicCount: number;
	totalHours: number;
}

export function getPlanStats(plan: LearningPlan): PlanStats {
	const topicCount = plan.modules.reduce(
		(count, mod) => count + mod.topics.length,
		0
	);
	return {
		moduleCount: plan.modules.length,
		topicCount,
		totalHours: plan.totalEstimatedHours,
	};
}

export function getModuleTotalHours(module: LearningModule): number {
	return roundHours(
		module.topics.reduce((sum, topic) => sum + topic.estimatedHours, 0)
	);
}
