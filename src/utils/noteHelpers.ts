import { LearningGoal, LearningModule, LearningTopic } from "../types";

export function sanitizeNoteFilename(name: string): string {
	return name
		.replace(/[\\/:*?"<>|]/g, " ")
		.replace(/\s+/g, " ")
		.replace(/^\.+|\.+$/g, "")
		.trim()
		.slice(0, 120);
}

export function normalizeFolderPath(folderPath: string): string {
	return folderPath
		.replace(/\\/g, "/")
		.split("/")
		.map((segment) => segment.trim())
		.filter((segment) => segment.length > 0 && segment !== "." && segment !== "..")
		.join("/");
}

export function buildDefaultNoteBasename(
	goalName: string,
	topicTitle: string
): string {
	const safeGoal = sanitizeNoteFilename(goalName) || "Learning Goal";
	const safeTopic = sanitizeNoteFilename(topicTitle) || "Learning Topic";
	return sanitizeNoteFilename(`${safeGoal} - ${safeTopic}`);
}

export function getNoteDisplayName(notePath: string): string {
	const parts = notePath.split("/");
	const filename = parts[parts.length - 1] ?? notePath;
	return filename.replace(/\.md$/i, "");
}

export function addNoteLinkToList(
	links: string[] | undefined,
	notePath: string
): string[] {
	const existing = links ?? [];
	if (existing.includes(notePath)) {
		return existing;
	}
	return [...existing, notePath];
}

export function removeNoteLinkFromList(
	links: string[] | undefined,
	notePath: string
): string[] {
	return (links ?? []).filter((item) => item !== notePath);
}

export function escapeYamlString(value: string): string {
	const normalized = value.replace(/\r?\n/g, " ");
	return `"${normalized.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export interface LearningNoteTemplateParams {
	goal: LearningGoal;
	module: LearningModule;
	topic: LearningTopic;
	prerequisiteTitles: string[];
}

export function buildLearningNoteContent(
	params: LearningNoteTemplateParams
): string {
	const { goal, module, topic, prerequisiteTitles } = params;
	const status = topic.status ?? "Not Started";

	const lines: string[] = [
		"---",
		`learnflow_goal_id: ${escapeYamlString(goal.id)}`,
		`learnflow_topic_id: ${escapeYamlString(topic.id)}`,
		`goal: ${escapeYamlString(goal.name)}`,
		`module: ${escapeYamlString(module.title)}`,
		`status: ${escapeYamlString(status)}`,
		`importance: ${escapeYamlString(topic.importance)}`,
		`difficulty: ${escapeYamlString(topic.difficulty)}`,
		`estimated_hours: ${topic.estimatedHours}`,
		"tags: [learnflow-note]",
		"---",
		"",
		`# ${topic.title}`,
		"",
		`- **Learning Goal:** ${goal.name}`,
		`- **Module:** Module ${module.order} — ${module.title}`,
		`- **Importance:** ${topic.importance}`,
		`- **Difficulty:** ${topic.difficulty}`,
		`- **Estimated Study Time:** ${topic.estimatedHours} ${
			topic.estimatedHours === 1 ? "hour" : "hours"
		}`,
		"",
	];

	if (goal.description.trim()) {
		lines.push("## Topic & Goal Context", "", goal.description.trim(), "");
	}

	lines.push("## Subtopics", "");
	if (topic.subtopics.length > 0) {
		for (const subtopic of topic.subtopics) {
			lines.push(`- ${subtopic}`);
		}
	} else {
		lines.push("- No subtopics listed.");
	}
	lines.push("");

	lines.push("## Suggested Learning Activities", "");
	if (topic.activities.length > 0) {
		for (const activity of topic.activities) {
			lines.push(`- [ ] ${activity}`);
		}
	} else {
		lines.push("- [ ] Review core concepts and practice.");
	}
	lines.push("");

	lines.push("## Prerequisites", "");
	if (prerequisiteTitles.length > 0) {
		for (const title of prerequisiteTitles) {
			lines.push(`- ${title}`);
		}
	} else {
		lines.push("- None");
	}
	lines.push("");

	lines.push(
		"## Personal Study Notes",
		"",
		"Write your summaries, key takeaways, code snippets, and questions here.",
		""
	);

	return lines.join("\n");
}
