"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useSubscription } from "@/hooks/useSubscription";
import { ScreenHeader, Card, Button } from "@/components/ui";
import { CloseIcon } from "@/components/ui/Icons";
import AdherenceWidget from "@/components/AdherenceWidget";
import WeightChart from "@/components/WeightChart";
import {
  getAdherenceStats,
  getSettings,
  getWeightHistory,
  logWeight,
  deleteWeightLog,
} from "@/lib/api";
import styles from "./page.module.css";

export default function ProgressPage() {
  const { isAuthenticated, loading: authLoading } = useAuth();
  const { showToast } = useToast();
  const { hasAccess, requireAccess, handleApiError, openUpgradeModal } =
    useSubscription();
  const router = useRouter();

  const [weightInput, setWeightInput] = useState("");
  const [weightError, setWeightError] = useState("");
  const [timeframe, setTimeframe] = useState(30);
  const [history, setHistory] = useState(null);
  const [userSettings, setUserSettings] = useState(null);
  const [adherenceStats, setAdherenceStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const deleteDialogRef = useRef(null);
  const deleteTitleId = useId();
  const pointerDownOutsideRef = useRef(false);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [authLoading, isAuthenticated, router]);

  const fetchAllData = useCallback(
    async (days = 30) => {
      const [histData, settingsData, statsData] = await Promise.all([
        getWeightHistory(days).catch((err) => {
          handleApiError(err);
          return null;
        }),
        getSettings().catch((err) => {
          handleApiError(err);
          return null;
        }),
        getAdherenceStats().catch((err) => {
          handleApiError(err);
          return null;
        }),
      ]);
      if (histData) setHistory(histData);
      if (settingsData) setUserSettings(settingsData);
      if (statsData) setAdherenceStats(statsData);
    },
    [handleApiError]
  );

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let ignore = false;
    async function loadInitial() {
      try {
        const [histData, settingsData, statsData] = await Promise.all([
          getWeightHistory(30).catch((err) => {
            handleApiError(err);
            return null;
          }),
          getSettings().catch((err) => {
            handleApiError(err);
            return null;
          }),
          getAdherenceStats().catch((err) => {
            handleApiError(err);
            return null;
          }),
        ]);
        if (!ignore) {
          if (histData) setHistory(histData);
          if (settingsData) setUserSettings(settingsData);
          if (statsData) setAdherenceStats(statsData);
        }
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    loadInitial();
    return () => {
      ignore = true;
    };
  }, [isAuthenticated, handleApiError]);

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;
    if (deleteTarget) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore in non-supporting test env
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [deleteTarget]);

  const handleTimeframeChange = async (days) => {
    setTimeframe(days);
    try {
      const histData = await getWeightHistory(days);
      if (histData) setHistory(histData);
    } catch (err) {
      handleApiError(err);
    }
  };

  const handleSaveWeight = async (e) => {
    e.preventDefault();
    if (!requireAccess("Upgrade to CoreControl Pro to log weight entries.")) {
      return;
    }

    const w = parseFloat(weightInput);
    if (Number.isNaN(w) || w < 25 || w > 300) {
      setWeightError("Weight must be between 25 and 300 kg");
      return;
    }
    setWeightError("");
    setSubmitting(true);

    try {
      await logWeight(w);
      setWeightInput("");
      showToast({
        type: "success",
        title: "Weight Saved",
        message: `Logged ${w} kg`,
      });
      await fetchAllData(timeframe);
    } catch (err) {
      if (
        handleApiError(
          err,
          "Your 7-day free trial has ended. Upgrade to log weight entries."
        )
      ) {
        return;
      }
      showToast(err?.message || "Failed to log weight", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const requestDeleteEntry = (entry) => {
    if (!requireAccess("Upgrade to CoreControl Pro to manage weight logs.")) {
      return;
    }
    setDeleteTarget(entry);
  };

  const confirmDeleteEntry = async () => {
    if (!deleteTarget || deletingId) return;
    setDeletingId(deleteTarget.id);
    try {
      await deleteWeightLog(deleteTarget.id);
      setDeleteTarget(null);
      showToast({
        type: "success",
        title: "Entry Deleted",
        message: "Weight entry removed from your history.",
      });
      await fetchAllData(timeframe);
    } catch (err) {
      if (
        handleApiError(
          err,
          "Your 7-day free trial has ended. Upgrade to delete weight entries."
        )
      ) {
        setDeleteTarget(null);
        return;
      }
      showToast(err?.message || "Failed to delete weight entry", "error");
    } finally {
      setDeletingId(null);
    }
  };

  const isOutsideDialog = (e, dialog) => {
    const rect = dialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  if (authLoading || !isAuthenticated || loading) {
    return (
      <main className={styles.main}>
        <ScreenHeader
          title="Progress & Adherence"
          subtitle="Weight Trend & Habit Analytics"
          maxWidth="720px"
        />
        <div className={styles.loader}>
          <div className={styles.loaderSpinner} />
          <span>Loading Progress...</span>
        </div>
      </main>
    );
  }

  const rawLogs = history?.logs || [];
  const logs = rawLogs.filter(
    (item) =>
      typeof item?.weight_kg === "number" &&
      item.weight_kg >= 25 &&
      item.weight_kg <= 300
  );

  const startWeight =
    history?.start_weight >= 25 && history?.start_weight <= 300
      ? history.start_weight
      : logs.length > 0
        ? logs[0].weight_kg
        : null;

  const currentWeight =
    history?.current_weight >= 25 && history?.current_weight <= 300
      ? history.current_weight
      : logs.length > 0
        ? logs[logs.length - 1].weight_kg
        : userSettings?.weight_kg || 75.0;

  const netChange =
    startWeight !== null && currentWeight !== null
      ? Number((currentWeight - startWeight).toFixed(1))
      : history?.net_change_kg ?? null;

  const goalDisplay = (userSettings?.goal_type || "fat_loss").replace(/_/g, " ");

  return (
    <main className={styles.main}>
      <ScreenHeader
        title="Progress & Adherence"
        subtitle="Weight Trend & Habit Analytics"
        maxWidth="720px"
      />

      <div className={styles.container}>
        {!hasAccess ? (
          <div className={styles.upgradeBanner}>
            <div className={styles.upgradeBannerText}>
              <p className={styles.upgradeBannerTitle}>CoreControl Pro Required</p>
              <p className={styles.upgradeBannerSub}>
                Subscribe to log weight updates and manage progress history.
              </p>
            </div>
            <button
              type="button"
              className={styles.upgradeBannerBtn}
              onClick={() =>
                openUpgradeModal(
                  "Download the FitScan app on Google Play to log weight entries or upgrade."
                )
              }
            >
              Get App
            </button>
          </div>
        ) : null}

        {/* Streak & Adherence Stats Card */}
        <AdherenceWidget stats={adherenceStats} />

        {/* Weight Progress & Targets Section */}
        <h2 className={styles.sectionTitle}>Weight Trend &amp; Targets</h2>

        {/* Weight Hero & Change Stats Box */}
        <Card variant="default" padding="lg" className={styles.heroCard}>
          <span className={styles.heroLabel}>CURRENT WEIGHT</span>
          <div className={styles.weightDisplayRow}>
            <span className={styles.weightVal}>{currentWeight}</span>
            <span className={styles.weightUnit}>kg</span>
          </div>
          <p className={styles.heroSubtext}>
            Goal: {goalDisplay} • target ~0.4 kg / week
          </p>

          <div className={styles.statsRow}>
            <div className={styles.statBox}>
              <span className={styles.statLabel}>Start</span>
              <span className={styles.statVal}>
                {startWeight !== null && startWeight !== undefined
                  ? `${startWeight} kg`
                  : "--"}
              </span>
            </div>
            <div className={styles.statBox}>
              <span className={styles.statLabel}>Current</span>
              <span className={styles.statVal}>
                {currentWeight !== null && currentWeight !== undefined
                  ? `${currentWeight} kg`
                  : "--"}
              </span>
            </div>
            <div className={styles.statBox}>
              <span className={styles.statLabel}>Net Change</span>
              <span
                className={`${styles.statVal} ${
                  netChange !== null && netChange < 0
                    ? styles.lossText
                    : netChange !== null && netChange > 0
                      ? styles.gainText
                      : ""
                }`}
              >
                {netChange !== null && netChange !== undefined
                  ? `${netChange > 0 ? "+" : ""}${netChange} kg`
                  : "--"}
              </span>
            </div>
          </div>
        </Card>

        {/* Visual Weight Trend Curve Chart */}
        <WeightChart
          logs={logs}
          currentTimeframe={timeframe}
          onTimeframeChange={handleTimeframeChange}
          targetWeight={userSettings?.target_weight ?? null}
        />

        {/* Quick Log Weight Form */}
        <h2 className={styles.sectionTitle}>Log Weight Entry</h2>
        <Card variant="default" padding="md">
          <form onSubmit={handleSaveWeight} noValidate>
            <div className={styles.weightRow}>
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                min="25"
                max="300"
                className={styles.input}
                placeholder="Enter weight in kg (e.g. 74.5)"
                aria-label="Weight in kilograms"
                value={weightInput}
                onChange={(e) => {
                  setWeightInput(e.target.value);
                  if (weightError) setWeightError("");
                }}
              />
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={submitting}
                className={styles.saveBtn}
              >
                Save
              </Button>
            </div>
            {weightError ? (
              <p className={styles.inputError} role="alert">
                {weightError}
              </p>
            ) : null}
          </form>
        </Card>

        {/* Weight Log History List */}
        <h2 className={styles.sectionTitle}>
          History (Past {timeframe} Days)
        </h2>
        <Card variant="default" padding="md">
          {logs.length === 0 ? (
            <p className={styles.emptyText}>
              No weight entries logged for this timeframe.
            </p>
          ) : (
            <div className={styles.historyList}>
              {logs
                .slice()
                .reverse()
                .map((item) => (
                  <div key={item.id} className={styles.historyRow}>
                    <span className={styles.historyDate}>
                      {item.logged_date}
                    </span>
                    <div className={styles.historyRight}>
                      <span className={styles.historyVal}>
                        {item.weight_kg} kg
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => requestDeleteEntry(item)}
                        className={styles.deleteEntryBtn}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </Card>
      </div>

      {/* Delete Weight Entry Confirmation Dialog */}
      <dialog
        ref={deleteDialogRef}
        className={styles.confirmDialog}
        aria-labelledby={deleteTitleId}
        onCancel={(e) => {
          if (deletingId) {
            e.preventDefault();
            return;
          }
          setDeleteTarget(null);
        }}
        onPointerDown={(e) => {
          const dialog = deleteDialogRef.current;
          pointerDownOutsideRef.current = Boolean(
            dialog && isOutsideDialog(e, dialog)
          );
        }}
        onPointerUp={(e) => {
          const dialog = deleteDialogRef.current;
          if (
            !deletingId &&
            pointerDownOutsideRef.current &&
            dialog &&
            isOutsideDialog(e, dialog)
          ) {
            setDeleteTarget(null);
          }
          pointerDownOutsideRef.current = false;
        }}
      >
        {deleteTarget ? (
          <div className={styles.confirmCard}>
            <button
              type="button"
              className={styles.confirmCloseBtn}
              onClick={() => setDeleteTarget(null)}
              disabled={Boolean(deletingId)}
              aria-label="Close delete confirmation"
            >
              <CloseIcon size={16} />
            </button>
            <h1 id={deleteTitleId} className={styles.confirmTitle}>
              Delete Entry
            </h1>
            <p className={styles.confirmBody}>
              Are you sure you want to remove the weight entry of{" "}
              <strong>{deleteTarget.weight_kg} kg</strong> on{" "}
              <strong>{deleteTarget.logged_date}</strong>?
            </p>
            <div className={styles.confirmActions}>
              <Button
                variant="secondary"
                size="md"
                onClick={() => setDeleteTarget(null)}
                disabled={Boolean(deletingId)}
                autoFocus
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="md"
                loading={Boolean(deletingId)}
                onClick={confirmDeleteEntry}
              >
                Delete
              </Button>
            </div>
          </div>
        ) : null}
      </dialog>
    </main>
  );
}
