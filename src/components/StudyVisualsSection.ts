import { setIcon } from "obsidian";
import type LearnFlowPlugin from "../main";
import {
	buildHeatmapDays,
	buildLast7DaysStats,
	calculateStudyStreaks,
	getCombinedActivityMap,
} from "../utils/activityHelpers";
import { getOverallProgressSummary } from "../utils/progressHelpers";
import { toDateKey } from "../utils/timeBlockHelpers";

const SVG_NS = "http://www.w3.org/2000/svg";

export function renderStudyVisualsSection(
	parent: HTMLElement,
	plugin: LearnFlowPlugin
): void {
	const today = new Date();
	const todayKey = toDateKey(today);
	const activityMap = getCombinedActivityMap(plugin.data);
	const streaks = calculateStudyStreaks(activityMap, today);
	const heatmapDays = buildHeatmapDays(activityMap, 16, today);
	const last7Days = buildLast7DaysStats(activityMap, today);
	const overall = getOverallProgressSummary(
		plugin.data.goals,
		plugin.data.plans,
		plugin.data.timeBlocks,
		todayKey
	);

	const grid = parent.createDiv({ cls: "learnflow-visuals-grid" });

	// Card 1: Study Activity Heatmap & Streak Counter
	const heatmapCard = grid.createDiv({ cls: "learnflow-visual-card" });
	const heatmapHeader = heatmapCard.createDiv({
		cls: "learnflow-visual-header",
	});

	const titleWrap = heatmapHeader.createDiv({
		cls: "learnflow-visual-title-group",
	});
	titleWrap.createEl("h2", {
		text: "Study Activity",
		cls: "learnflow-panel-title",
	});
	titleWrap.createSpan({
		text: `${streaks.totalActiveDays} active ${
			streaks.totalActiveDays === 1 ? "day" : "days"
		}`,
		cls: "learnflow-visual-sub",
	});

	const streakPills = heatmapHeader.createDiv({
		cls: "learnflow-streak-pills",
	});

	const currentPill = streakPills.createSpan({
		cls:
			streaks.currentStreak > 0
				? "learnflow-streak-pill is-active"
				: "learnflow-streak-pill",
	});
	const flameIcon = currentPill.createSpan({ cls: "learnflow-streak-icon" });
	setIcon(flameIcon, "flame");
	currentPill.createSpan({
		text: `${streaks.currentStreak} day streak`,
	});

	streakPills.createSpan({
		text: `Best: ${streaks.longestStreak} ${
			streaks.longestStreak === 1 ? "day" : "days"
		}`,
		cls: "learnflow-streak-pill",
	});

	const heatmapScroll = heatmapCard.createDiv({
		cls: "learnflow-heatmap-scroll",
	});
	const heatmapGrid = heatmapScroll.createDiv({
		cls: "learnflow-heatmap-grid",
		attr: {
			role: "grid",
			"aria-label": "16-week study activity heatmap",
		},
	});

	for (const day of heatmapDays) {
		const classes = ["learnflow-heatmap-cell", `level-${day.level}`];
		if (day.isToday) classes.push("is-today");
		if (day.isFuture) classes.push("is-future");

		heatmapGrid.createDiv({
			cls: classes.join(" "),
			attr: {
				role: "gridcell",
				title: day.tooltip,
				"aria-label": day.tooltip,
			},
		});
	}

	const legendRow = heatmapCard.createDiv({ cls: "learnflow-heatmap-legend" });
	legendRow.createSpan({ text: "Less", cls: "learnflow-heatmap-legend-text" });
	for (let lvl = 0; lvl <= 4; lvl += 1) {
		legendRow.createDiv({
			cls: `learnflow-heatmap-cell level-${lvl} is-legend`,
			attr: { "aria-hidden": "true" },
		});
	}
	legendRow.createSpan({ text: "More", cls: "learnflow-heatmap-legend-text" });

	// Card 2: Weekly Rhythm Bar Chart & SVG Progress Ring
	const rhythmCard = grid.createDiv({
		cls: "learnflow-visual-card learnflow-rhythm-card",
	});
	const rhythmHeader = rhythmCard.createDiv({
		cls: "learnflow-visual-header",
	});
	rhythmHeader.createEl("h2", {
		text: "Weekly Rhythm",
		cls: "learnflow-panel-title",
	});
	rhythmHeader.createSpan({
		text: "Last 7 days",
		cls: "learnflow-visual-sub",
	});

	const rhythmBody = rhythmCard.createDiv({ cls: "learnflow-rhythm-body" });

	// SVG Circular Progress Ring
	const ringWrap = rhythmBody.createDiv({ cls: "learnflow-ring-wrap" });
	const pct = Math.max(0, Math.min(100, overall.overallPercentage));
	const size = 88;
	const stroke = 8;
	const radius = (size - stroke) / 2;
	const circumference = 2 * Math.PI * radius;
	const dashOffset = circumference - (pct / 100) * circumference;

	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
	svg.setAttribute("width", String(size));
	svg.setAttribute("height", String(size));
	svg.setAttribute("class", "learnflow-progress-ring");
	svg.setAttribute("role", "img");
	svg.setAttribute(
		"aria-label",
		`Overall topic completion ${pct} percent`
	);

	const trackCircle = document.createElementNS(SVG_NS, "circle");
	trackCircle.setAttribute("cx", String(size / 2));
	trackCircle.setAttribute("cy", String(size / 2));
	trackCircle.setAttribute("r", String(radius));
	trackCircle.setAttribute("class", "learnflow-ring-track");
	trackCircle.setAttribute("stroke-width", String(stroke));
	svg.appendChild(trackCircle);

	const progressCircle = document.createElementNS(SVG_NS, "circle");
	progressCircle.setAttribute("cx", String(size / 2));
	progressCircle.setAttribute("cy", String(size / 2));
	progressCircle.setAttribute("r", String(radius));
	progressCircle.setAttribute("class", "learnflow-ring-fill");
	progressCircle.setAttribute("stroke-width", String(stroke));
	progressCircle.setAttribute("stroke-dasharray", String(circumference));
	progressCircle.setAttribute("stroke-dashoffset", String(dashOffset));
	svg.appendChild(progressCircle);

	ringWrap.appendChild(svg);

	const ringCenter = ringWrap.createDiv({ cls: "learnflow-ring-center" });
	ringCenter.createSpan({ text: `${pct}%`, cls: "learnflow-ring-value" });
	ringCenter.createSpan({ text: "Done", cls: "learnflow-ring-label" });

	// 7-Day Mini Bar Chart
	const maxScore = Math.max(
		1,
		...last7Days.map((d) => (d.minutes > 0 ? d.minutes : d.completedItems * 15))
	);

	const chart = rhythmBody.createDiv({
		cls: "learnflow-minibar-chart",
		attr: { role: "img", "aria-label": "Past 7 days study activity chart" },
	});

	for (const day of last7Days) {
		const rawScore =
			day.minutes > 0 ? day.minutes : day.completedItems * 15;
		const barPct =
			rawScore > 0 ? Math.max(12, Math.round((rawScore / maxScore) * 100)) : 4;
		const tooltip =
			day.completedItems === 0 && day.minutes === 0
				? `${day.date}: No study activity`
				: `${day.date}: ${day.completedItems} ${
						day.completedItems === 1 ? "activity" : "activities"
				  }${day.minutes > 0 ? ` (${day.minutes}m)` : ""}`;

		const col = chart.createDiv({
			cls: day.isToday
				? "learnflow-minibar-col is-today"
				: "learnflow-minibar-col",
			attr: { title: tooltip, "aria-label": tooltip },
		});
		const barTrack = col.createDiv({ cls: "learnflow-minibar-track" });
		const barFill = barTrack.createDiv({
			cls:
				rawScore > 0
					? "learnflow-minibar-fill is-active"
					: "learnflow-minibar-fill",
		});
		barFill.style.height = `${barPct}%`;
		col.createSpan({ text: day.dayLabel, cls: "learnflow-minibar-label" });
	}
}
