import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const esbuild = require(path.join(projectRoot, "node_modules", "esbuild"));

async function loadSourceModule(relativeEntry: string): Promise<Record<string, any>> {
	const result = await esbuild.build({
		absWorkingDir: projectRoot,
		entryPoints: [relativeEntry],
		bundle: true,
		platform: "node",
		format: "cjs",
		write: false,
	});
	const code = result.outputFiles[0].text;
	const mod = { exports: {} as Record<string, any> };
	const fn = new Function("exports", "require", "module", code);
	fn(mod.exports, require, mod);
	return mod.exports;
}

function makeSampleData() {
	return {
		settings: {
			geminiApiKey: "",
			geminiModel: "gemini-3.5-flash-lite",
			defaultDailyHours: 2,
			preferredStudyStartTime: "09:00",
			notesFolder: "LearnFlow Notes",
		},
		goals: [
			{
				id: "g_active",
				name: "Machine Learning",
				description: "Core ML",
				knowledgeLevel: "Intermediate",
				durationValue: 4,
				durationUnit: "weeks",
				dailyHours: 2,
				status: "Active",
				createdAt: "2027-01-01T00:00:00.000Z",
				updatedAt: "2027-01-01T00:00:00.000Z",
			},
			{
				id: "g_inactive",
				name: "Paused Goal",
				description: "Not active",
				knowledgeLevel: "Beginner",
				durationValue: 2,
				durationUnit: "weeks",
				dailyHours: 1,
				status: "Inactive",
				createdAt: "2027-01-01T00:00:00.000Z",
				updatedAt: "2027-01-01T00:00:00.000Z",
			},
		],
		plans: {
			g_active: {
				goalId: "g_active",
				model: "gemini-3.5-flash-lite",
				generatedAt: "2027-01-01T00:00:00.000Z",
				summary: "Sample plan",
				totalEstimatedHours: 8,
				modules: [
					{
						id: "m1",
						order: 1,
						title: "Foundations",
						description: "Basics",
						topics: [
							{
								id: "t1",
								title: "Linear Algebra",
								subtopics: ["Vectors"],
								importance: "High",
								difficulty: "Beginner",
								estimatedHours: 2,
								activities: ["Practice"],
								prerequisites: [],
								status: "Completed",
							},
							{
								id: "t2",
								title: "Gradient Descent",
								subtopics: ["Learning rate"],
								importance: "High",
								difficulty: "Intermediate",
								estimatedHours: 2,
								activities: ["Code"],
								prerequisites: ["t1"],
								status: "In Progress",
							},
							{
								id: "t3",
								title: "Backpropagation",
								subtopics: ["Chain rule"],
								importance: "High",
								difficulty: "Intermediate",
								estimatedHours: 2,
								activities: ["Derive"],
								prerequisites: ["t2"],
								status: "Not Started",
							},
							{
								id: "t4",
								title: "Regularization",
								subtopics: ["L2"],
								importance: "Medium",
								difficulty: "Intermediate",
								estimatedHours: 2,
								activities: ["Read"],
								prerequisites: [],
								status: "Not Started",
							},
						],
					},
				],
			},
			g_inactive: {
				goalId: "g_inactive",
				model: "gemini-3.5-flash-lite",
				generatedAt: "2027-01-01T00:00:00.000Z",
				summary: "Paused plan",
				totalEstimatedHours: 2,
				modules: [
					{
						id: "m_in",
						order: 1,
						title: "Intro",
						description: "",
						topics: [
							{
								id: "t_in",
								title: "Overview",
								subtopics: [],
								importance: "Low",
								difficulty: "Beginner",
								estimatedHours: 2,
								activities: [],
								prerequisites: [],
								status: "Completed",
							},
						],
					},
				],
			},
		},
		timeBlocks: [
			{
				id: "tb_done",
				goalId: "g_active",
				topicId: "t1",
				date: "2027-01-02",
				startTime: "08:00",
				endTime: "09:00",
				completed: true,
				createdAt: "2027-01-01T00:00:00.000Z",
				updatedAt: "2027-01-01T00:00:00.000Z",
			},
			{
				id: "tb_pending_1",
				goalId: "g_active",
				topicId: "t2",
				date: "2027-01-02",
				startTime: "10:00",
				endTime: "11:30",
				completed: false,
				createdAt: "2027-01-01T00:00:00.000Z",
				updatedAt: "2027-01-01T00:00:00.000Z",
			},
			{
				id: "tb_pending_2",
				goalId: "g_active",
				topicId: "t3",
				date: "2027-01-03",
				startTime: "10:00",
				endTime: "11:00",
				completed: false,
				createdAt: "2027-01-01T00:00:00.000Z",
				updatedAt: "2027-01-01T00:00:00.000Z",
			},
		],
		studyActivityLog: {},
		offDays: [],
		dailyCapacityOverrides: {},
	};
}

/**
 * Extracts all style-rule selectors from a CSS file, ignoring comments,
 * @keyframes stops, and descending cleanly into @media / @container blocks.
 */
function extractCssRuleSelectors(cssText: string): Array<{ selector: string; line: number }> {
	const cleaned = cssText.replace(/\/\*[\s\S]*?\*\//g, (match) =>
		match.replace(/[^\n]/g, " ")
	);

	const results: Array<{ selector: string; line: number }> = [];
	const stack: Array<{ isKeyframes: boolean }> = [];
	let buffer = "";
	let bufferStartLine = 1;
	let currentLine = 1;

	for (let i = 0; i < cleaned.length; i += 1) {
		const ch = cleaned[i];
		if (ch === "\n") {
			currentLine += 1;
		}

		if (ch === "{") {
			const prelude = buffer.trim();
			buffer = "";
			const isAtRule = prelude.startsWith("@");
			const isKeyframes = /^@(?:-webkit-)?keyframes\b/i.test(prelude);

			if (isAtRule) {
				stack.push({ isKeyframes });
			} else {
				const insideKeyframes = stack.some((item) => item.isKeyframes);
				if (!insideKeyframes && prelude.length > 0) {
					const parts = prelude
						.split(",")
						.map((p) => p.replace(/\s+/g, " ").trim())
						.filter(Boolean);
					for (const selector of parts) {
						results.push({ selector, line: bufferStartLine });
					}
				}
				stack.push({ isKeyframes: false });
			}
			bufferStartLine = currentLine;
		} else if (ch === "}") {
			stack.pop();
			buffer = "";
			bufferStartLine = currentLine;
		} else {
			if (!buffer.trim() && !/\s/.test(ch)) {
				bufferStartLine = currentLine;
			}
			buffer += ch;
		}
	}

	return results;
}

function isScopedSelector(selector: string): boolean {
	if (selector.includes(".learnflow-")) {
		return true;
	}
	return false;
}

// ---------------------------------------------------------------------------
// 1. Data & Progress Helpers
// ---------------------------------------------------------------------------
test("Progress Helpers: empty state returns zeros, never NaN or undefined", async () => {
	const progress = await loadSourceModule("src/utils/progressHelpers.ts");
	const goalHelpers = await loadSourceModule("src/utils/goalHelpers.ts");

	const emptyGoalStats = goalHelpers.getGoalStats([]);
	assert.deepEqual(emptyGoalStats, {
		total: 0,
		active: 0,
		inactive: 0,
		totalActiveDailyHours: 0,
	});

	const emptyOverall = progress.getOverallProgressSummary(
		[],
		{},
		[],
		"2027-01-02",
		new Date(2027, 0, 2, 12, 0, 0)
	);
	assert.equal(emptyOverall.activeGoalsCount, 0);
	assert.equal(emptyOverall.totalTopics, 0);
	assert.equal(emptyOverall.completedTopics, 0);
	assert.equal(emptyOverall.inProgressTopics, 0);
	assert.equal(emptyOverall.notStartedTopics, 0);
	assert.equal(emptyOverall.overallPercentage, 0);
	assert.equal(Number.isNaN(emptyOverall.overallPercentage), false);
	assert.deepEqual(emptyOverall.goalProgressList, []);
	assert.equal(emptyOverall.todayActivity.totalSessions, 0);
	assert.equal(emptyOverall.todayActivity.completedSessions, 0);
	assert.equal(emptyOverall.todayActivity.allocatedHours, 0);
	assert.equal(emptyOverall.todayActivity.completedHours, 0);
	assert.equal(emptyOverall.weeklyActivity.allocatedHours, 0);

	const noPlanGoal = {
		id: "g0",
		name: "Empty Goal",
		description: "",
		knowledgeLevel: "Beginner",
		durationValue: 1,
		durationUnit: "weeks",
		dailyHours: 1,
		status: "Active",
		createdAt: "",
		updatedAt: "",
	};
	const gpNoPlan = progress.getGoalProgressSummary(noPlanGoal, undefined);
	assert.equal(gpNoPlan.hasPlan, false);
	assert.equal(gpNoPlan.percentage, 0);
	assert.equal(gpNoPlan.totalTopics, 0);

	const zeroTopicPlan = {
		goalId: "g0",
		model: "gemini-3.5-flash-lite",
		generatedAt: "",
		summary: "",
		totalEstimatedHours: 0,
		modules: [{ id: "m0", order: 1, title: "Empty", description: "", topics: [] }],
	};
	const gpZeroTopics = progress.getGoalProgressSummary(noPlanGoal, zeroTopicPlan);
	assert.equal(gpZeroTopics.percentage, 0);
	assert.equal(Number.isNaN(gpZeroTopics.percentage), false);
});

test("Progress Helpers: computes active goal, topic, and time block percentages accurately", async () => {
	const progress = await loadSourceModule("src/utils/progressHelpers.ts");
	const data = makeSampleData();
	const summary = progress.getOverallProgressSummary(
		data.goals,
		data.plans,
		data.timeBlocks,
		"2027-01-02",
		new Date(2027, 0, 2, 12, 0, 0)
	);

	// Inactive goal g_inactive must not inflate overall active topic completion
	assert.equal(summary.activeGoalsCount, 1);
	assert.equal(summary.totalTopics, 4);
	assert.equal(summary.completedTopics, 1);
	assert.equal(summary.inProgressTopics, 1);
	assert.equal(summary.notStartedTopics, 2);
	assert.equal(summary.overallPercentage, 25);

	assert.equal(summary.todayActivity.totalSessions, 2);
	assert.equal(summary.todayActivity.completedSessions, 1);
	assert.equal(summary.todayActivity.allocatedHours, 2.5);
	assert.equal(summary.todayActivity.completedHours, 1);
});

// ---------------------------------------------------------------------------
// 2. Activity & Streak Helpers
// ---------------------------------------------------------------------------
test("Activity & Streak Helpers: logs activity, merges blocks, computes streaks & heatmap levels", async () => {
	const activity = await loadSourceModule("src/utils/activityHelpers.ts");
	const data = makeSampleData();

	// Empty streak state
	const emptyStreaks = activity.calculateStudyStreaks({}, new Date(2027, 0, 2, 12, 0, 0));
	assert.deepEqual(emptyStreaks, {
		currentStreak: 0,
		longestStreak: 0,
		totalActiveDays: 0,
		studiedToday: false,
	});

	// Record study activity across a 3-day streak ending 2027-01-02
	activity.recordStudyActivity(data, 45, 2, "2026-12-31");
	activity.recordStudyActivity(data, 60, 1, "2027-01-01");
	activity.recordStudyActivity(data, 120, 4, "2027-01-02");
	activity.recordStudyActivity(data, -20, 0, "2027-01-02"); // ignored safely

	assert.deepEqual(data.studyActivityLog["2027-01-02"], {
		completedItems: 4,
		minutes: 120,
	});

	// Historical 4-day streak to verify longestStreak > currentStreak
	for (const dateKey of ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]) {
		activity.recordStudyActivity(data, 30, 1, dateKey);
	}

	const combined = activity.getCombinedActivityMap(data);
	const streaks = activity.calculateStudyStreaks(combined, new Date(2027, 0, 2, 12, 0, 0));
	assert.deepEqual(streaks, {
		currentStreak: 3,
		longestStreak: 4,
		totalActiveDays: 7,
		studiedToday: true,
	});

	// Heatmap grid (30 weeks = 210 cells) and intensity levels
	const today = new Date(2027, 0, 2, 12, 0, 0);
	const cells = activity.buildHeatmapDays(combined, 30, today);
	assert.equal(cells.length, 210);

	const todayCell = cells.find((c: any) => c.date === "2027-01-02");
	assert.ok(todayCell);
	assert.equal(todayCell.isToday, true);
	assert.equal(todayCell.level, 4); // score = 4 + 120/30 = 8 => level 4
	assert.match(todayCell.tooltip, /2027-01-02: 4 activities \(120m\)/);

	const inactiveCell = cells.find((c: any) => c.date === "2026-12-20");
	assert.ok(inactiveCell);
	assert.equal(inactiveCell.level, 0);

	const oneDayCell = cells.find((c: any) => c.date === "2026-12-10");
	assert.ok(oneDayCell);
	assert.ok(oneDayCell.level >= 1 && oneDayCell.level <= 4);

	// Mon-Sun weekly stats & milestone helper
	const weekly = activity.buildMonSunWeeklyStats(combined, today);
	assert.equal(weekly.days.length, 7);
	assert.equal(weekly.totalHours, 3.8); // 45 + 60 + 120 = 225m = 3.75h -> 3.8h
	assert.equal(activity.getTotalLoggedHours(combined), 5.8); // 345m -> 5.8h
	assert.deepEqual(activity.getNextStreakMilestone(3), { target: 7, daysRemaining: 4 });
});

// ---------------------------------------------------------------------------
// 3. Scheduler & Auto-Cascade Engine
// ---------------------------------------------------------------------------
test("Scheduler Engine: postpone, off-day toggle, capacity override, pin & bulk shift preserve data", async () => {
	const scheduler = await loadSourceModule("src/utils/schedulerHelpers.ts");

	// A. Off-Day (Tour Mode) shifts pending blocks & cascades pending topics without losing data
	const dOff = makeSampleData();
	const originalCount = dOff.timeBlocks.length;
	const offResult = scheduler.toggleOffDay(dOff, "2027-01-02");
	assert.equal(offResult.isOffDay, true);
	assert.equal(offResult.shiftedCount, 1);
	assert.equal(dOff.timeBlocks.length, originalCount); // zero data loss
	assert.equal(
		dOff.timeBlocks.find((b: any) => b.id === "tb_done").date,
		"2027-01-02"
	); // completed block preserved
	assert.equal(
		dOff.timeBlocks.find((b: any) => b.id === "tb_pending_1").date,
		"2027-01-03"
	); // pending block shifted to next available day

	const schedAfterOff = scheduler.buildCascadingSchedule(dOff, "2027-01-02");
	assert.equal(schedAfterOff.byDate["2027-01-02"], undefined);
	assert.equal(schedAfterOff.projectedEndByGoal.g_active, "2027-01-05");

	// Toggle Off-Day back off
	const offRemoved = scheduler.toggleOffDay(dOff, "2027-01-02");
	assert.equal(offRemoved.isOffDay, false);
	assert.equal(dOff.timeBlocks.length, originalCount);

	// B. Leave Day capacity override pulls future topics forward
	scheduler.setDailyCapacityOverride(dOff, "2027-01-02", 4);
	const schedLeave = scheduler.buildCascadingSchedule(dOff, "2027-01-02");
	assert.equal(schedLeave.byDate["2027-01-02"].length, 2);
	assert.equal(schedLeave.projectedEndByGoal.g_active, "2027-01-03");

	// C. Postpone to tomorrow skips Off-Days and preserves duration
	const dPost = makeSampleData();
	scheduler.toggleOffDay(dPost, "2027-01-03"); // marks 01-03 off (shifts tb_pending_2 to 01-04)
	const postRes = scheduler.postponeTimeBlockToTomorrow(dPost, "tb_pending_1");
	assert.equal(postRes.ok, true);
	assert.equal(postRes.newDate, "2027-01-04");
	const postponedBlock = dPost.timeBlocks.find((b: any) => b.id === "tb_pending_1");
	assert.equal(postponedBlock.date, "2027-01-04");
	assert.equal(dPost.timeBlocks.length, 3);

	const postCompleted = scheduler.postponeTimeBlockToTomorrow(dPost, "tb_done");
	assert.equal(postCompleted.ok, false);

	// D. Bulk shift (+7d) shifts all pending blocks while keeping completed blocks and count intact
	const dShift = makeSampleData();
	const shiftRes = scheduler.shiftPendingTimeBlocks(dShift, "2027-01-02", 7);
	assert.deepEqual(shiftRes, { shiftedCount: 2, skippedCount: 0 });
	assert.equal(dShift.timeBlocks.length, 3);
	assert.equal(dShift.timeBlocks.find((b: any) => b.id === "tb_done").date, "2027-01-02");
	assert.equal(dShift.timeBlocks.find((b: any) => b.id === "tb_pending_1").date, "2027-01-09");
	assert.equal(dShift.timeBlocks.find((b: any) => b.id === "tb_pending_2").date, "2027-01-10");

	// E. Pin topic & moveTimeBlock preserve duration and reject overlapping slots
	const dPin = makeSampleData();
	assert.equal(scheduler.pinTopicToDate(dPin, "g_active", "t2", "2027-01-05"), true);
	const pinnedSched = scheduler.buildCascadingSchedule(dPin, "2027-01-02");
	const t2Item = pinnedSched.allItems.find((i: any) => i.topicId === "t2");
	const t3Item = pinnedSched.allItems.find((i: any) => i.topicId === "t3");
	assert.equal(t2Item.dateKey, "2027-01-05");
	assert.ok(t3Item.dateKey >= "2027-01-05");

	const moveOk = scheduler.moveTimeBlock(dPin, "tb_pending_1", "2027-01-03", "13:00");
	assert.equal(moveOk.ok, true);
	const moved = dPin.timeBlocks.find((b: any) => b.id === "tb_pending_1");
	assert.equal(moved.startTime, "13:00");
	assert.equal(moved.endTime, "14:30"); // preserves 90m duration
	const moveConflict = scheduler.moveTimeBlock(dPin, "tb_pending_1", "2027-01-03", "10:30");
	assert.equal(moveConflict.ok, false);
});

// ---------------------------------------------------------------------------
// 4. CSS Scoping Audit
// ---------------------------------------------------------------------------
test("CSS Scoping Audit: styles.css contains no unscoped global selectors", () => {
	const cssPath = path.join(projectRoot, "styles.css");
	const cssText = fs.readFileSync(cssPath, "utf8");
	const selectors = extractCssRuleSelectors(cssText);

	assert.ok(selectors.length > 0, "Expected styles.css to contain style rules");

	const unscoped = selectors.filter((entry) => !isScopedSelector(entry.selector));
	assert.equal(
		unscoped.length,
		0,
		`Found unscoped global CSS selectors:\n${unscoped
			.map((u) => `  line ${u.line}: ${u.selector}`)
			.join("\n")}`
	);
});
