"use client";

import { Fragment, useId, useMemo, useState } from "react";
import styles from "./WeightChart.module.css";

function TrendEmptyIcon() {
  return (
    <svg
      width="44"
      height="44"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3 17l6-6 4 4 8-8"
        stroke="var(--color-primary)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M17 7h4v4"
        stroke="var(--color-primary)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="3" cy="17" r="1.5" fill="var(--color-primary)" />
      <circle cx="9" cy="11" r="1.5" fill="var(--color-primary)" />
      <circle cx="13" cy="15" r="1.5" fill="var(--color-primary)" />
      <circle cx="21" cy="7" r="1.5" fill="var(--color-primary)" />
    </svg>
  );
}

export default function WeightChart({
  logs = null,
  historyData = null,
  currentTimeframe = 30,
  onTimeframeChange,
  targetWeight = null,
}) {
  const gradientId = useId().replace(/:/g, "");
  const [selectedKey, setSelectedKey] = useState(null);

  const validLogs = useMemo(() => {
    const source = Array.isArray(logs)
      ? logs
      : Array.isArray(historyData?.logs)
        ? historyData.logs
        : [];
    return source
      .filter(
        (l) =>
          typeof l?.weight_kg === "number" &&
          l.weight_kg >= 25 &&
          l.weight_kg <= 300
      )
      .slice()
      .sort((a, b) => (a.logged_date > b.logged_date ? 1 : -1));
  }, [logs, historyData]);

  const handleTimeframeSelect = (days) => {
    setSelectedKey(null);
    onTimeframeChange?.(days);
  };

  if (validLogs.length === 0) {
    return (
      <div className={styles.card}>
        <div className={styles.headerRow}>
          <div className={styles.titleCol}>
            <h3 className={styles.title}>Weight &amp; Body Trend</h3>
            <p className={styles.subtitle}>Track your body composition changes</p>
          </div>

          <div className={styles.timeframeRow} role="group" aria-label="Weight chart timeframe">
            {[7, 30, 90].map((days) => (
              <button
                key={days}
                type="button"
                className={`${styles.tfBtn} ${
                  currentTimeframe === days ? styles.tfBtnActive : ""
                }`}
                onClick={() => handleTimeframeSelect(days)}
              >
                {days}D
              </button>
            ))}
          </div>
        </div>

        <div className={styles.emptyContainer}>
          <TrendEmptyIcon />
          <p className={styles.emptyTitle}>No weight entries logged yet</p>
          <p className={styles.emptySub}>
            Log your current weight below to start plotting your trend line
          </p>
        </div>
      </div>
    );
  }

  const weights = validLogs.map((l) => l.weight_kg);
  const minWeight = Math.min(...weights);
  const maxWeight = Math.max(...weights);
  const firstWeight = validLogs[0].weight_kg;
  const latestWeight = validLogs[validLogs.length - 1].weight_kg;
  const netDeltaNum = Number((latestWeight - firstWeight).toFixed(1));
  const netDeltaStr = netDeltaNum > 0 ? `+${netDeltaNum}` : `${netDeltaNum}`;

  // SVG Chart Geometry
  const chartHeight = 176;
  const paddingTop = 26;
  const paddingBottom = 34;
  const paddingLeft = 34;
  const paddingRight = 34;
  const usableHeight = chartHeight - paddingTop - paddingBottom;

  const baseWidth = 480;
  const pointSpacing = Math.max(
    52,
    Math.floor((baseWidth - paddingLeft - paddingRight) / Math.max(validLogs.length - 1, 1))
  );
  const totalChartWidth = Math.max(
    baseWidth,
    (validLogs.length - 1) * pointSpacing + paddingLeft + paddingRight
  );

  const rawRange = maxWeight - minWeight;
  const yPadding = rawRange === 0 ? 1.0 : Math.max(0.5, rawRange * 0.15);
  const minY = minWeight - yPadding;
  const maxY = maxWeight + yPadding;
  const effectiveRange = maxY - minY;

  const points = validLogs.map((item, idx) => {
    const x =
      validLogs.length === 1
        ? totalChartWidth / 2
        : paddingLeft + idx * pointSpacing;
    const y =
      chartHeight -
      paddingBottom -
      ((item.weight_kg - minY) / effectiveRange) * usableHeight;
    const key = String(item.id ?? `${item.logged_date}-${idx}`);
    return { ...item, x, y, idx, key };
  });

  let pathD = "";
  let areaD = "";

  if (points.length === 1) {
    pathD = `M ${points[0].x - 24} ${points[0].y} L ${points[0].x + 24} ${points[0].y}`;
    areaD = `M ${points[0].x - 24} ${chartHeight - paddingBottom} L ${points[0].x - 24} ${points[0].y} L ${points[0].x + 24} ${points[0].y} L ${points[0].x + 24} ${chartHeight - paddingBottom} Z`;
  } else {
    pathD = points.reduce(
      (acc, p, i) => (i === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`),
      ""
    );
    const lastP = points[points.length - 1];
    const firstP = points[0];
    areaD = `${pathD} L ${lastP.x} ${chartHeight - paddingBottom} L ${firstP.x} ${chartHeight - paddingBottom} Z`;
  }

  const activePoint =
    (selectedKey ? points.find((p) => p.key === selectedKey) : null) ||
    points[points.length - 1];

  const deltaFromStart = activePoint
    ? Number((activePoint.weight_kg - firstWeight).toFixed(1))
    : 0;
  const deltaFromStartStr =
    deltaFromStart > 0 ? `+${deltaFromStart}` : `${deltaFromStart}`;

  const targetY =
    typeof targetWeight === "number" && targetWeight >= minY && targetWeight <= maxY
      ? chartHeight -
        paddingBottom -
        ((targetWeight - minY) / effectiveRange) * usableHeight
      : null;

  const activePointTag =
    activePoint.weight_kg === minWeight && points.length > 1
      ? "Lowest"
      : activePoint.weight_kg === maxWeight && points.length > 1
        ? "Peak"
        : activePoint.idx === points.length - 1
          ? "Current"
          : "Entry";

  return (
    <div className={styles.card}>
      {/* Header Row */}
      <div className={styles.headerRow}>
        <div className={styles.titleCol}>
          <h3 className={styles.title}>Weight &amp; Body Trend</h3>
          <div className={styles.summaryBadgeRow}>
            <span className={`${styles.pill} ${styles.minPill}`}>
              Min {minWeight.toFixed(1)}kg
            </span>
            <span className={`${styles.pill} ${styles.maxPill}`}>
              Max {maxWeight.toFixed(1)}kg
            </span>
            <span
              className={`${styles.pill} ${
                netDeltaNum <= 0 ? styles.lossPill : styles.gainPill
              }`}
            >
              {netDeltaStr} kg
            </span>
          </div>
        </div>

        {/* Timeframe Selector Buttons */}
        <div className={styles.timeframeRow} role="group" aria-label="Weight chart timeframe">
          {[7, 30, 90].map((days) => (
            <button
              key={days}
              type="button"
              className={`${styles.tfBtn} ${
                currentTimeframe === days ? styles.tfBtnActive : ""
              }`}
              onClick={() => handleTimeframeSelect(days)}
            >
              {days}D
            </button>
          ))}
        </div>
      </div>

      {/* Floating Active Tooltip Callout */}
      {activePoint ? (
        <div className={styles.tooltipBox} key={activePoint.key}>
          <div className={styles.tooltipLeft}>
            <span className={styles.tooltipDate}>{activePoint.logged_date}</span>
            <span className={styles.tooltipVal}>
              {activePoint.weight_kg.toFixed(1)} kg
            </span>
          </div>
          <div className={styles.tooltipRight}>
            <span className={styles.tooltipTag}>{activePointTag}</span>
            {points.length > 1 ? (
              <span
                className={`${styles.tooltipDelta} ${
                  deltaFromStart <= 0 ? styles.lossText : styles.gainText
                }`}
              >
                {deltaFromStartStr} kg
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Scrollable / Responsive SVG Trend Graph */}
      <div className={styles.chartScroll}>
        <div
          className={styles.chartCanvas}
          style={{ minWidth: `${totalChartWidth}px`, height: `${chartHeight}px` }}
        >
          <svg
            className={styles.svg}
            viewBox={`0 0 ${totalChartWidth} ${chartHeight}`}
            preserveAspectRatio="none"
            role="img"
            aria-label="Weight trend line chart"
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2E6B34" stopOpacity="0.32" />
                <stop offset="75%" stopColor="#2E6B34" stopOpacity="0.08" />
                <stop offset="100%" stopColor="#2E6B34" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Baseline Grid Line */}
            <line
              x1={16}
              y1={chartHeight - paddingBottom}
              x2={totalChartWidth - 16}
              y2={chartHeight - paddingBottom}
              stroke="var(--color-border)"
              strokeWidth="1"
            />

            {/* Optional Target Weight Reference Line */}
            {targetY !== null ? (
              <>
                <line
                  x1={16}
                  y1={targetY}
                  x2={totalChartWidth - 16}
                  y2={targetY}
                  stroke="#2E6B34"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
                <text
                  x={totalChartWidth - 20}
                  y={targetY - 5}
                  fontSize="11"
                  fill="#2E6B34"
                  fontWeight="600"
                  textAnchor="end"
                >
                  Target {targetWeight}kg
                </text>
              </>
            ) : null}

            {/* Area Fill & Stroke Line */}
            <path d={areaD} fill={`url(#${gradientId})`} />
            <path
              d={pathD}
              fill="none"
              stroke="#2E6B34"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Min / Max Reference Y-Labels */}
            <text
              x={paddingLeft}
              y={paddingTop - 10}
              fontSize="11"
              fill="var(--color-text-secondary)"
              fontWeight="600"
            >
              {maxY.toFixed(1)} kg
            </text>
            <text
              x={paddingLeft}
              y={chartHeight - paddingBottom + 16}
              fontSize="11"
              fill="var(--color-text-secondary)"
              fontWeight="600"
            >
              {minY.toFixed(1)} kg
            </text>

            {/* Data Point SVG Circles */}
            {points.map((p) => {
              const isSelected = activePoint && activePoint.idx === p.idx;
              const isMax = p.weight_kg === maxWeight && points.length > 1;
              const isMin = p.weight_kg === minWeight && points.length > 1;
              const circleStroke = isMin ? "#2E6B34" : isMax ? "#D95D4E" : "#2E6B34";

              return (
                <Fragment key={p.key}>
                  {isSelected ? (
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={10}
                      fill="rgba(46, 107, 52, 0.20)"
                      stroke="rgba(46, 107, 52, 0.5)"
                      strokeWidth={1.5}
                    />
                  ) : null}
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={isSelected ? 6 : 4.5}
                    fill="#FFFFFF"
                    stroke={circleStroke}
                    strokeWidth={isSelected ? 2.5 : 2}
                  />
                </Fragment>
              );
            })}
          </svg>

          {/* Interactive Hit Targets & Date Labels */}
          {points.map((p) => {
            const dateParts = p.logged_date ? p.logged_date.split("-") : [];
            const shortDate =
              dateParts.length >= 3 ? `${dateParts[1]}/${dateParts[2]}` : p.logged_date;
            const isSelected = activePoint && activePoint.idx === p.idx;
            const leftPct = (p.x / totalChartWidth) * 100;
            const topPct = (p.y / chartHeight) * 100;

            return (
              <Fragment key={`hit-${p.key}`}>
                <button
                  type="button"
                  className={styles.nodeTouchTarget}
                  style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                  onClick={() => setSelectedKey(p.key)}
                  aria-label={`${p.logged_date}: ${p.weight_kg.toFixed(1)} kg`}
                  aria-pressed={isSelected}
                />
                <span
                  className={`${styles.dateLabel} ${
                    isSelected ? styles.dateLabelActive : ""
                  }`}
                  style={{ left: `${leftPct}%`, top: `${chartHeight - 19}px` }}
                >
                  {shortDate}
                </span>
              </Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}
