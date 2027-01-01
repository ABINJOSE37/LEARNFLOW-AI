import { requestUrl } from "obsidian";
import { LearningGoal, LearningPlan } from "../types";
import { formatDuration } from "../utils/goalHelpers";
import type { PdfAttachment } from "../utils/pdfHelpers";
import { parseAndValidatePlanJson } from "../utils/planHelpers";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_MODEL = DEFAULT_GEMINI_MODEL;

export function buildGeminiEndpoint(model: string): string {
	const resolvedModel = model.trim() || DEFAULT_GEMINI_MODEL;
	return `https://generativelanguage.googleapis.com/v1beta/models/${resolvedModel}:generateContent`;
}

export const GEMINI_ENDPOINT = buildGeminiEndpoint(DEFAULT_GEMINI_MODEL);

export interface HttpPostRequest {
	url: string;
	headers: Record<string, string>;
	body: string;
}

export interface HttpPostResponse {
	status: number;
	text: string;
	json: unknown;
}

export type HttpPostFn = (request: HttpPostRequest) => Promise<HttpPostResponse>;

async function defaultObsidianHttpPost(
	request: HttpPostRequest
): Promise<HttpPostResponse> {
	const response = await requestUrl({
		url: request.url,
		method: "POST",
		contentType: "application/json",
		headers: request.headers,
		body: request.body,
		throw: false,
	});
	let parsedJson: unknown = null;
	try {
		parsedJson = response.json;
	} catch {
		parsedJson = null;
	}
	return {
		status: response.status,
		text: response.text,
		json: parsedJson,
	};
}

export function buildLearningPlanPrompt(
	goal: LearningGoal,
	pdfFileName?: string,
	extraInstructions?: string
): string {
	const totalDays =
		goal.durationUnit === "weeks"
			? goal.durationValue * 7
			: goal.durationValue;
	const totalAvailableHours = Math.round(totalDays * goal.dailyHours * 10) / 10;
	const durationLabel = formatDuration(goal.durationValue, goal.durationUnit);

	const lines = [
		"You are an expert curriculum designer and study coach.",
		"Create a realistic, personalised, well-structured learning plan for the following student goal.",
		"",
		`Goal Name: ${goal.name}`,
		`Goal Description: ${goal.description || "No additional description provided."}`,
		`Current Knowledge Level: ${goal.knowledgeLevel}`,
		`Target Duration: ${durationLabel} (${totalDays} days)`,
		`Daily Available Study Hours: ${goal.dailyHours} hours/day (approx. ${totalAvailableHours} total study hours available)`,
		"",
		"Requirements:",
		"1. Divide the goal into logical learning modules arranged from foundational concepts to practical mastery.",
		"2. Give each module a clear title and concise description.",
		"3. Divide every module into concrete topics tailored to the learner's current knowledge level.",
		"4. Under each topic, list 2 to 5 specific subtopics.",
		'5. For every topic, specify importance ("High", "Medium", or "Low"), difficulty ("Beginner", "Intermediate", or "Advanced"), and realistic estimatedHours (number).',
		"6. Keep the total estimatedHours across all topics realistic for the learner's total available study hours.",
		"7. For every topic, include 2 to 4 practical suggested learning activities (e.g., reading documentation, watching tutorials, practising examples, solving exercises, building mini-tasks).",
		"8. For each topic, include prerequisites as an array of exact topic titles from this same learning plan that should be understood first. Use an empty array when no prerequisite is needed.",
		"9. Do not create circular dependencies. Prerequisites must appear earlier in the learning sequence whenever possible.",
		"10. Provide a concise 1-2 sentence overall summary of the learning plan.",
	];

	if (pdfFileName) {
		lines.push(
			"",
			`Attached Syllabus PDF: ${pdfFileName}`,
			"Syllabus Instructions:",
			`- Extract and organize the modules, topics, and subtopics directly from the attached syllabus PDF ("${pdfFileName}").`,
			"- Preserve the syllabus coverage and logical sequence, and do not invent unrelated topics absent from the syllabus.",
			"- Tailor the pacing, difficulty classification, suggested activities, and estimatedHours to the learner's goal settings above."
		);
	}

	const trimmedExtra = extraInstructions?.trim();
	if (trimmedExtra) {
		lines.push(
			"",
			"Extra Focus / Instructions from Learner:",
			trimmedExtra
		);
	}

	return lines.join("\n");
}

const MAX_SYLLABUS_CHARS = 45000;

export function buildSyllabusLearningPlanPrompt(
	goal: LearningGoal,
	syllabusText: string,
	fileName: string
): string {
	const totalDays =
		goal.durationUnit === "weeks"
			? goal.durationValue * 7
			: goal.durationValue;
	const totalAvailableHours = Math.round(totalDays * goal.dailyHours * 10) / 10;
	const durationLabel = formatDuration(goal.durationValue, goal.durationUnit);

	const trimmedSyllabus = syllabusText.trim();
	const clippedSyllabus =
		trimmedSyllabus.length > MAX_SYLLABUS_CHARS
			? `${trimmedSyllabus.slice(0, MAX_SYLLABUS_CHARS)}\n\n[Truncated due to length]`
			: trimmedSyllabus;

	return [
		"You are an expert curriculum designer and study coach.",
		"Analyze the uploaded syllabus PDF text below and convert it into a structured, personalised learning plan for the student's goal.",
		"",
		`Goal Name: ${goal.name}`,
		`Goal Description: ${goal.description || "No additional description provided."}`,
		`Current Knowledge Level: ${goal.knowledgeLevel}`,
		`Target Duration: ${durationLabel} (${totalDays} days)`,
		`Daily Available Study Hours: ${goal.dailyHours} hours/day (approx. ${totalAvailableHours} total study hours available)`,
		`Uploaded Syllabus File: ${fileName}`,
		"",
		"CRITICAL SYLLABUS RULES:",
		"1. Base all modules, topics, and subtopics strictly on the syllabus text provided below.",
		"2. Do NOT invent unrelated topics or chapters that are absent from the syllabus.",
		"3. Arrange modules and topics in a sensible learning order matching the syllabus progression.",
		"4. Under each topic, list 2 to 5 specific subtopics grounded in the syllabus.",
		'5. For every topic, determine importance ("High", "Medium", or "Low"), difficulty ("Beginner", "Intermediate", or "Advanced"), and realistic estimatedHours (number) aligned with the learner\'s available study hours.',
		"6. For every topic, include 2 to 4 practical suggested learning activities.",
		"7. For each topic, include prerequisites as an array of exact topic titles from this same learning plan that should be learned before it. Use an empty array when no prerequisite is needed.",
		"8. Do not create circular prerequisite dependencies.",
		"9. Provide a concise 1-2 sentence overall summary of the syllabus-based learning plan.",
		"",
		"UPLOADED SYLLABUS TEXT:",
		clippedSyllabus,
	].join("\n");
}

const LEARNING_PLAN_RESPONSE_SCHEMA = {
	type: "object",
	properties: {
		summary: {
			type: "string",
			description: "Short 1-2 sentence overview of the personalised plan.",
		},
		modules: {
			type: "array",
			description: "Ordered list of learning modules.",
			items: {
				type: "object",
				properties: {
					title: { type: "string" },
					description: { type: "string" },
					topics: {
						type: "array",
						items: {
							type: "object",
							properties: {
								title: { type: "string" },
								subtopics: {
									type: "array",
									items: { type: "string" },
								},
								importance: {
									type: "string",
									enum: ["High", "Medium", "Low"],
								},
								difficulty: {
									type: "string",
									enum: ["Beginner", "Intermediate", "Advanced"],
								},
								estimatedHours: { type: "number" },
								activities: {
									type: "array",
									items: { type: "string" },
								},
								prerequisites: {
									type: "array",
									items: { type: "string" },
								},
							},
							required: [
								"title",
								"subtopics",
								"importance",
								"difficulty",
								"estimatedHours",
								"activities",
								"prerequisites",
							],
						},
					},
				},
				required: ["title", "description", "topics"],
			},
		},
	},
	required: ["summary", "modules"],
};

function sanitizeErrorMessage(message: string, apiKey: string): string {
	if (!apiKey) {
		return message;
	}
	return message.split(apiKey).join("[REDACTED]");
}

function extractApiErrorMessage(response: HttpPostResponse): string {
	if (response.json && typeof response.json === "object") {
		const errObj = (response.json as { error?: { message?: unknown } }).error;
		if (errObj && typeof errObj.message === "string" && errObj.message.trim()) {
			return errObj.message.trim();
		}
	}
	return "";
}

function extractGeminiCandidateText(payload: unknown): string {
	if (!payload || typeof payload !== "object") {
		throw new Error("Unexpected response from Gemini API.");
	}

	const root = payload as {
		candidates?: Array<{
			finishReason?: string;
			content?: {
				parts?: Array<{ text?: string }>;
			};
		}>;
		promptFeedback?: {
			blockReason?: string;
		};
	};

	if (root.promptFeedback?.blockReason) {
		throw new Error(
			`Request was blocked by Gemini safety filters (${root.promptFeedback.blockReason}).`
		);
	}

	const firstCandidate = root.candidates?.[0];
	if (!firstCandidate) {
		throw new Error("Gemini did not return any plan candidates. Please try again.");
	}

	if (
		firstCandidate.finishReason &&
		firstCandidate.finishReason !== "STOP" &&
		firstCandidate.finishReason !== "MAX_TOKENS"
	) {
		throw new Error(
			`Gemini stopped early (${firstCandidate.finishReason}). Please try again.`
		);
	}

	const parts = firstCandidate.content?.parts ?? [];
	const combinedText = parts
		.map((part) => (typeof part.text === "string" ? part.text : ""))
		.join("")
		.trim();

	if (!combinedText) {
		throw new Error("Gemini returned an empty plan. Please try again.");
	}

	return combinedText;
}

export async function generateLearningPlanWithGemini(
	goal: LearningGoal,
	apiKey: string,
	httpPost: HttpPostFn = defaultObsidianHttpPost,
	model: string = DEFAULT_GEMINI_MODEL,
	pdfAttachment?: PdfAttachment,
	extraInstructions?: string
): Promise<LearningPlan> {
	return requestGeminiLearningPlan(
		goal,
		buildLearningPlanPrompt(goal, pdfAttachment?.fileName, extraInstructions),
		apiKey,
		httpPost,
		model,
		pdfAttachment
	);
}

export async function generatePlanFromSyllabusWithGemini(
	goal: LearningGoal,
	syllabusText: string,
	fileName: string,
	apiKey: string,
	httpPost: HttpPostFn = defaultObsidianHttpPost,
	model: string = DEFAULT_GEMINI_MODEL
): Promise<LearningPlan> {
	if (!syllabusText.trim()) {
		throw new Error(
			"Extracted syllabus text is empty. Please upload a valid text-based PDF syllabus first."
		);
	}
	return requestGeminiLearningPlan(
		goal,
		buildSyllabusLearningPlanPrompt(goal, syllabusText, fileName),
		apiKey,
		httpPost,
		model
	);
}

async function requestGeminiLearningPlan(
	goal: LearningGoal,
	promptText: string,
	apiKey: string,
	httpPost: HttpPostFn = defaultObsidianHttpPost,
	model: string = DEFAULT_GEMINI_MODEL,
	pdfAttachment?: PdfAttachment
): Promise<LearningPlan> {
	const resolvedModel = model.trim() || DEFAULT_GEMINI_MODEL;
	const trimmedKey = apiKey.trim();
	if (!trimmedKey) {
		throw new Error(
			"Google Gemini API key is missing. Please add your API key in LearnFlow AI Settings."
		);
	}

	const parts: Array<
		| { text: string }
		| { inlineData: { mimeType: "application/pdf"; data: string } }
	> = [{ text: promptText }];

	if (pdfAttachment) {
		parts.push({
			inlineData: {
				mimeType: "application/pdf",
				data: pdfAttachment.base64,
			},
		});
	}

	const requestBody = {
		contents: [
			{
				role: "user",
				parts,
			},
		],
		generationConfig: {
			temperature: 0.3,
			responseMimeType: "application/json",
			responseSchema: LEARNING_PLAN_RESPONSE_SCHEMA,
		},
	};

	let response: HttpPostResponse;
	try {
		response = await httpPost({
			url: buildGeminiEndpoint(resolvedModel),
			headers: {
				"x-goog-api-key": trimmedKey,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(requestBody),
		});
	} catch (err: unknown) {
		const rawMsg =
			err instanceof Error ? err.message : "Network connection failed.";
		throw new Error(
			`Network error while contacting Gemini API: ${sanitizeErrorMessage(
				rawMsg,
				trimmedKey
			)}`
		);
	}

	if (response.status < 200 || response.status >= 300) {
		const apiDetail = sanitizeErrorMessage(
			extractApiErrorMessage(response),
			trimmedKey
		);
		if (response.status === 400 || response.status === 401 || response.status === 403) {
			throw new Error(
				apiDetail
					? `Gemini API authentication or request error (${response.status}): ${apiDetail}`
					: `Gemini API key appears invalid or unauthorized (HTTP ${response.status}). Please check your key in Settings.`
			);
		}
		if (response.status === 429) {
			throw new Error(
				"Gemini API rate limit or quota exceeded (HTTP 429). Please wait a moment and try again."
			);
		}
		throw new Error(
			apiDetail
				? `Gemini API error (HTTP ${response.status}): ${apiDetail}`
				: `Gemini API request failed with status ${response.status}. Please try again.`
		);
	}

	const candidatePayload =
		response.json ??
		(() => {
			try {
				return JSON.parse(response.text);
			} catch {
				return null;
			}
		})();

	const rawPlanText = extractGeminiCandidateText(candidatePayload);
	return parseAndValidatePlanJson(rawPlanText, goal.id, resolvedModel);
}
