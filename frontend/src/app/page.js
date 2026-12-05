"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { useAuth } from "@/context/AuthContext";
import ProgressRing from "@/components/ProgressRing";
import MacroProgressBar from "@/components/MacroProgressBar";
import MealInput from "@/components/MealInput";
import MealCard from "@/components/MealCard";
import DateStrip from "@/components/DateStrip";
import CalendarGrid from "@/components/CalendarGrid";
import OnboardingWizard from "@/components/OnboardingWizard";
import MealPlanSelector from "@/components/MealPlanSelector";
import MissedMealBanner from "@/components/MissedMealBanner";
import MorningBriefingCard from "@/components/MorningBriefingCard";
import FloatingScanButton from "@/components/FloatingScanButton";
import ProUpgradeModal from "@/components/ProUpgradeModal";
import { useSubscription } from "@/hooks/useSubscription";
import {
  getDailySummary,
  getMorningBriefing,
  logMeal,
  scanMealImage,
  deleteMeal,
  updateFoodItemPortion,
  getCalendarMonth,
  getSettings,
  getAdherenceStats,
  updateUserGoals,
  getSuggestedMealPlans,
  selectMealPlan,
} from "@/lib/api";
import { uploadMealImageToFirebase } from "@/lib/firebase";
import styles from "./page.module.css";

function formatDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function isSameDay(d1, d2) {
  return formatDateStr(d1) === formatDateStr(d2);
}

export default function Home() {
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const {
    hasAccess,
    isPro,
    trialDaysRemaining,
    isPaywallOpen,
    openPaywall,
    closePaywall,
    refreshSubscription,
  } = useSubscription();
  const router = useRouter();

  const today = useMemo(() => new Date(), []);
  const [selectedDate, setSelectedDate] = useState(today);
  const [summary, setSummary] = useState(null);
  const [adherenceStats, setAdherenceStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarData, setCalendarData] = useState(null);
  const [calendarYear, setCalendarYear] = useState(today.getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(today.getMonth() + 1);

  // Onboarding & Meal Plan State
  const [wizardOpen, setWizardOpen] = useState(false);
  const [planSelectorOpen, setPlanSelectorOpen] = useState(false);
  const [userSettings, setUserSettings] = useState(null);
  const [suggestedPlans, setSuggestedPlans] = useState(null);
  const [dateLoading, setDateLoading] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [targetMealType, setTargetMealType] = useState(null);
  const [morningBriefing, setMorningBriefing] = useState(null);
  const [briefingDismissed, setBriefingDismissed] = useState(false);
  const hasCheckedOnboarding = useRef(false);
  const initialLoadedRef = useRef(false);
  const lastUserIdRef = useRef(user?.id);
  const loadedCalendarMonthRef = useRef({ year: today.getFullYear(), month: today.getMonth() + 1 });

  const isToday = isSameDay(selectedDate, today);
  const hasActiveMealPlan = Boolean(
    userSettings?.selected_meal_plan &&
    (typeof userSettings.selected_meal_plan === "object"
      ? Object.keys(userSettings.selected_meal_plan).length > 0
      : Boolean(userSettings.selected_meal_plan))
  );
  const hasGoalSet = Boolean(
    userSettings?.height_cm &&
    userSettings?.weight_kg &&
    hasActiveMealPlan &&
    !wizardOpen &&
    !planSelectorOpen
  );

  const dynamicMeal = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 11) return { type: "breakfast", label: "Log Breakfast" };
    if (hour < 16) return { type: "lunch", label: "Log Lunch" };
    if (hour < 19) return { type: "snack", label: "Log Snack" };
    return { type: "dinner", label: "Log Dinner" };
  }, []);

  // Track window scroll for dynamic sticky header streak transition
  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 60);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push("/login");
    }
  }, [authLoading, isAuthenticated, router]);

  const showToast = (message, type = "success") => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  };

  const fetchSummary = useCallback(async (date) => {
    try {
      const dateStr = formatDateStr(date);
      const data = await getDailySummary(dateStr);
      setSummary(data);
    } catch (err) {
      if (err.message?.includes("Session expired")) return;
      showToast("Failed to load data", "error");
    }
  }, []);

  const fetchStats = useCallback(async () => {
    try {
      const stats = await getAdherenceStats();
      setAdherenceStats(stats);
    } catch (err) {
      // Fail silently
    }
  }, []);

  const fetchSettings = useCallback(async () => {
    try {
      const settings = await getSettings();
      setUserSettings(settings);
      if (!hasCheckedOnboarding.current) {
        hasCheckedOnboarding.current = true;
        // Prompt wizard only if user is missing body metrics
        if (!settings?.height_cm || !settings?.weight_kg) {
          setWizardOpen(true);
        } else if (!settings?.selected_meal_plan) {
          setPlanSelectorOpen(true);
        }
      }
    } catch (err) {
      // Fail silently
    }
  }, []);

  const fetchBriefing = useCallback(async () => {
    try {
      const todayKey = formatDateStr(new Date());
      const dismissedDate = localStorage.getItem("corecontrol_briefing_dismissed_date");
      if (dismissedDate === todayKey) {
        await Promise.resolve();
        setBriefingDismissed(true);
        return;
      }
      const data = await getMorningBriefing();
      if (data && data.visible && data.briefing) {
        setMorningBriefing(data);
      }
    } catch (err) {
      // Non-critical, fail silently
    }
  }, []);

  // Handle Wizard Complete -> Save goals & generate meal plans
  const handleWizardComplete = async (goalData) => {
    try {
      const updatedSettings = await updateUserGoals(goalData);
      setUserSettings(updatedSettings);
      setWizardOpen(false);

      if (!hasAccess) {
        openPaywall("meal_plan");
        return;
      }

      // Open Plan Selector & fetch AI suggestions
      setPlanSelectorOpen(true);
      showToast("Metrics updated! Generating meal plans...");
      const plansData = await getSuggestedMealPlans();
      setSuggestedPlans(plansData);
    } catch (err) {
      if (err.status === 402 || err.code === "TRIAL_EXPIRED") {
        setWizardOpen(false);
        openPaywall("meal_plan");
        return;
      }
      showToast(err.message || "Failed to save goals", "error");
    }
  };

  // Handle Plan Selection -> Activate chosen plan
  const handleSelectMealPlan = async (chosenPlan) => {
    try {
      const updated = await selectMealPlan(chosenPlan);
      setUserSettings(updated);
      setPlanSelectorOpen(false);
      showToast(`Activated plan: ${chosenPlan.title}`);
      fetchSummary(selectedDate);
    } catch (err) {
      if (err.status === 402 || err.code === "TRIAL_EXPIRED") {
        setPlanSelectorOpen(false);
        openPaywall("meal_plan");
        return;
      }
      showToast(err.message || "Failed to activate meal plan", "error");
    }
  };

  const fetchCalendar = useCallback(async (year, month) => {
    try {
      const data = await getCalendarMonth(year, month);
      setCalendarData((prev) => {
        const prevDays = prev?.days || [];
        const newDays = data?.days || [];
        const map = new Map();
        prevDays.forEach((d) => map.set(d.date, d));
        newDays.forEach((d) => map.set(d.date, d));
        return {
          ...data,
          days: Array.from(map.values()),
        };
      });
    } catch (err) {
      // Calendar is non-critical, fail silently
    }
  }, []);

  // Reset initialLoadedRef across SPA sessions when switching accounts or logging out
  useEffect(() => {
    if (!isAuthenticated) {
      initialLoadedRef.current = false;
      hasCheckedOnboarding.current = false;
      lastUserIdRef.current = null;
      return;
    }
    const currentId = user?.id || user?.uid || null;
    if (currentId && lastUserIdRef.current !== currentId) {
      initialLoadedRef.current = false;
      hasCheckedOnboarding.current = false;
      lastUserIdRef.current = currentId;
    }
  }, [isAuthenticated, user?.id, user?.uid]);

  // Initial load: Fetch summary, stats, settings, and calendar once upon authentication
  useEffect(() => {
    if (!isAuthenticated || initialLoadedRef.current) return;
    initialLoadedRef.current = true;

    async function initDashboard() {
      const d = selectedDate || today;
      const day = d.getDay();
      const monday = new Date(d);
      monday.setDate(d.getDate() - ((day + 6) % 7));
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);

      const promises = [
        fetchSummary(selectedDate),
        fetchStats(),
        fetchSettings(),
        fetchBriefing(),
        fetchCalendar(calendarYear, calendarMonth),
      ];

      // If current week spans across two months (e.g. Sep 28 - Oct 4), fetch both months so all dots display!
      const monYear = monday.getFullYear();
      const monMonth = monday.getMonth() + 1;
      const sunYear = sunday.getFullYear();
      const sunMonth = sunday.getMonth() + 1;
      if (monYear !== calendarYear || monMonth !== calendarMonth) {
        promises.push(fetchCalendar(monYear, monMonth));
      }
      if (sunYear !== calendarYear || sunMonth !== calendarMonth) {
        promises.push(fetchCalendar(sunYear, sunMonth));
      }

      try {
        await Promise.all(promises);
      } catch (err) {
        showToast(err.message || "Failed to load dashboard data. Please check your connection.", "error");
      } finally {
        setLoading(false);
      }
    }

    initDashboard();
  }, [isAuthenticated, selectedDate, today, calendarYear, calendarMonth, fetchSummary, fetchStats, fetchSettings, fetchBriefing, fetchCalendar]);

  // When selectedDate changes: ONLY fetch daily summary (avoids calling 4 APIs & keeps DOM mounted)
  useEffect(() => {
    if (!initialLoadedRef.current) return;
    setDateLoading(true);
    fetchSummary(selectedDate).finally(() => setDateLoading(false));

    // Silently refresh calendar only if date crosses into a different month
    const newYear = selectedDate.getFullYear();
    const newMonth = selectedDate.getMonth() + 1;
    if (newYear !== loadedCalendarMonthRef.current.year || newMonth !== loadedCalendarMonthRef.current.month) {
      loadedCalendarMonthRef.current = { year: newYear, month: newMonth };
      setCalendarYear(newYear);
      setCalendarMonth(newMonth);
      fetchCalendar(newYear, newMonth);
    }
  }, [selectedDate, fetchSummary, fetchCalendar]);

  const handleWeekChange = useCallback((newWeekDates) => {
    if (!newWeekDates || newWeekDates.length === 0) return;
    const firstDay = newWeekDates[0];
    const lastDay = newWeekDates[newWeekDates.length - 1];
    const m1 = firstDay.getMonth() + 1;
    const y1 = firstDay.getFullYear();
    const m2 = lastDay.getMonth() + 1;
    const y2 = lastDay.getFullYear();

    fetchCalendar(y1, m1);
    if (m1 !== m2 || y1 !== y2) {
      fetchCalendar(y2, m2);
    }
  }, [fetchCalendar]);

  const handleDateSelect = (date) => {
    setSelectedDate(date);
    setCalendarOpen(false);
  };

  const handleMonthChange = (year, month) => {
    loadedCalendarMonthRef.current = { year, month };
    setCalendarYear(year);
    setCalendarMonth(month);
    fetchCalendar(year, month);
  };

  const triggerConfettiReward = async () => {
    try {
      const confetti = (await import("canvas-confetti")).default;
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.65 },
        zIndex: 9999,
      });
    } catch {
      // Confetti is a non-critical visual flourish
    }
  };

  const handleLogMeal = async (rawInput, mealType) => {
    if (!hasAccess) {
      openPaywall("log_meal");
      return;
    }
    if (!userSettings?.height_cm || !userSettings?.weight_kg) {
      showToast("Please set your fitness and calorie goal before logging meals.", "error");
      setWizardOpen(true);
      return;
    }
    setSubmitting(true);
    try {
      const dateStr = formatDateStr(selectedDate);
      await logMeal(rawInput, mealType, dateStr);
      triggerConfettiReward();
      await Promise.all([
        fetchSummary(selectedDate),
        fetchStats(),
        fetchCalendar(calendarYear, calendarMonth),
      ]);
      showToast("Meal logged & macros updated!");
    } catch (err) {
      if (err.status === 402 || err.code === "TRIAL_EXPIRED") {
        openPaywall("trial_expired");
        return;
      }
      showToast(err.message || "Failed to log meal", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleScanMealImage = async (imageFile, rawInput, mealType) => {
    if (!hasAccess) {
      openPaywall("scan_meal");
      return;
    }
    if (!userSettings?.height_cm || !userSettings?.weight_kg) {
      showToast("Please set your fitness and calorie goal before scanning meals.", "error");
      setWizardOpen(true);
      return;
    }
    setSubmitting(true);
    try {
      const dateStr = formatDateStr(selectedDate);
      let imageUrl = null;
      try {
        imageUrl = await uploadMealImageToFirebase(imageFile, user?.id || "user");
      } catch (uploadErr) {
        console.warn("Firebase image upload failed:", uploadErr);
      }
      await scanMealImage(imageFile, rawInput, mealType, dateStr, imageUrl);
      triggerConfettiReward();
      await Promise.all([
        fetchSummary(selectedDate),
        fetchStats(),
        fetchCalendar(calendarYear, calendarMonth),
      ]);
      showToast("Photo analyzed & meal logged!");
    } catch (err) {
      if (err.status === 402 || err.code === "TRIAL_EXPIRED") {
        openPaywall("trial_expired");
        return;
      }
      showToast(err.message || "Failed to analyze food photo", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteMeal = async (mealId) => {
    try {
      await deleteMeal(mealId);
      await Promise.all([
        fetchSummary(selectedDate),
        fetchStats(),
        fetchCalendar(calendarYear, calendarMonth),
      ]);
      showToast("Meal removed");
    } catch (err) {
      showToast("Failed to delete meal", "error");
    }
  };

  const handleUpdateItemPortion = async (mealId, itemId, newQuantity) => {
    try {
      await updateFoodItemPortion(mealId, itemId, newQuantity);
      await Promise.all([
        fetchSummary(selectedDate),
        fetchStats(),
        fetchCalendar(calendarYear, calendarMonth),
      ]);
      showToast("Portion & macros updated");
    } catch (err) {
      showToast(err.message || "Failed to update portion", "error");
      throw err;
    }
  };

  const handleTriggerMealLog = (mealType) => {
    if (!hasAccess) {
      openPaywall("log_meal");
      return;
    }
    if (!userSettings?.height_cm || !userSettings?.weight_kg) {
      showToast("Please set your fitness and calorie goal before logging meals.", "error");
      setWizardOpen(true);
      return;
    }
    setTargetMealType(mealType);
    const inputEl = document.getElementById("meal-input");
    if (inputEl) {
      inputEl.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => inputEl.focus(), 300);
    }
  };

  const handleFloatingScanClick = () => {
    if (!hasAccess) {
      openPaywall("scan_meal");
      return;
    }
    if (!userSettings?.height_cm || !userSettings?.weight_kg) {
      showToast("Please set your fitness and calorie goal before scanning meals.", "error");
      setWizardOpen(true);
      return;
    }
    if (!isToday) {
      setSelectedDate(today);
    }
    const fileInput = document.getElementById("meal-file-input");
    if (fileInput) {
      fileInput.click();
    }
  };

  const dateLabel = selectedDate.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  if (authLoading || (!isAuthenticated && !authLoading)) {
    return (
      <main className={styles.main}>
        <div className={styles.loader}>
          <Image
            src="/corecontrol_logo.png"
            alt="CoreControl"
            width={64}
            height={64}
            priority
            style={{ width: "64px", height: "64px", borderRadius: "16px", objectFit: "cover", marginBottom: "0.25rem", boxShadow: "0 4px 16px rgba(0,0,0,0.4)" }}
          />
          <div className={styles.loaderSpinner} />
          <span>Loading CoreControl...</span>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.main}>
      {/* Toast notifications */}
      {toasts.length > 0 && (
        <div className="toast-container">
          {toasts.map((toast) => (
            <div key={toast.id} className={`toast ${toast.type}`}>
              {toast.message}
            </div>
          ))}
        </div>
      )}

      {/* Onboarding Wizard Modal for New Users */}
      {wizardOpen && (
        <OnboardingWizard
          initialSettings={userSettings}
          onComplete={handleWizardComplete}
          onCancel={() => setWizardOpen(false)}
        />
      )}

      {/* Meal Plan Selector Modal */}
      {planSelectorOpen && (
        <MealPlanSelector
          initialPlans={suggestedPlans}
          onSelectPlan={handleSelectMealPlan}
          onBackToWizard={() => {
            setPlanSelectorOpen(false);
            setWizardOpen(true);
          }}
        />
      )}

      <div className={styles.container}>
        {/* Header */}
        <header className={styles.header}>
          <div className={styles.brand}>
            <div className={styles.logoRow}>
              <Image
                src="/corecontrol_logo.png"
                alt="CoreControl"
                width={36}
                height={36}
                priority
                className={styles.logoImage}
              />
              <h1 className={styles.logoTitle}>CoreControl</h1>
            </div>
            <p className={styles.date}>{dateLabel}</p>
          </div>
        </header>

        {/* Date Strip (Sticky weekly bar) */}
        <section className={styles.stickyDateSection}>
          <DateStrip
            selectedDate={selectedDate}
            onDateSelect={handleDateSelect}
            calendarData={calendarData}
            calendarOpen={calendarOpen}
            onToggleCalendar={() => setCalendarOpen(!calendarOpen)}
            adherenceStats={adherenceStats}
            isScrolled={isScrolled}
            onWeekChange={handleWeekChange}
          />
        </section>

        {/* Calendar Grid (expandable) */}
        {calendarOpen && (
          <section>
            <CalendarGrid
              year={calendarYear}
              month={calendarMonth}
              calendarData={calendarData}
              selectedDate={selectedDate}
              calendarGoal={summary?.calorie_goal || 2000}
              onDateSelect={handleDateSelect}
              onMonthChange={handleMonthChange}
            />
          </section>
        )}

        {/* Progress Ring & Segregated Macro Progress Bars */}
        {loading ? (
          <div className={styles.loader} style={{ height: "200px" }}>
            <div className={styles.loaderSpinner} />
          </div>
        ) : (
          <div className={styles.mainContent} style={{ opacity: dateLoading ? 0.65 : 1, transition: "opacity 0.2s ease" }}>
            {/* Compact Streak Badge */}
            {adherenceStats && (
              <Link
                href="/progress"
                className={styles.streakBadge}
                style={{
                  opacity: isScrolled ? 0 : 1,
                  transform: isScrolled ? "scale(0.95) translateY(-8px)" : "scale(1) translateY(0)",
                  pointerEvents: isScrolled ? "none" : "auto",
                  transition: "opacity 0.25s ease, transform 0.25s ease",
                }}
              >
                <span><strong>{adherenceStats.current_streak}</strong> day streak</span>
                <span className={styles.streakDot}>•</span>
                <span>{adherenceStats.weekly_adherence_score}% weekly</span>
                <span className={styles.streakArrow}>→</span>
              </Link>
            )}

            <section className={styles.progressSection}>
              <ProgressRing
                consumed={summary?.total_calories || 0}
                goal={summary?.calorie_goal || 2000}
              />
              <MacroProgressBar summary={summary} />
            </section>

            {/* Morning Welcome Feedback & Improvements Card */}
            {isToday && morningBriefing && !briefingDismissed && (
              <MorningBriefingCard
                briefingData={morningBriefing}
                onDismiss={() => {
                  setBriefingDismissed(true);
                  localStorage.setItem("corecontrol_briefing_dismissed_date", formatDateStr(new Date()));
                }}
                onLogBreakfast={() => handleTriggerMealLog("breakfast")}
              />
            )}

            {/* Missed Meal Alert Banner (Personalized, randomized, with planned macros) */}
            {isToday && hasActiveMealPlan && (
              <MissedMealBanner
                user={user}
                userSettings={userSettings}
                summary={summary}
                isToday={isToday}
                onLogMeal={handleTriggerMealLog}
              />
            )}

            {/* Meal Input (Text or Image Scan) — only for today */}
            {isToday && (
              <section className={styles.section}>
                <MealInput
                  onSubmit={handleLogMeal}
                  onScanImage={handleScanMealImage}
                  isLoading={submitting}
                  recentItems={summary?.recent_items || []}
                  activeMealType={targetMealType}
                />
              </section>
            )}

            {/* Meals List */}
            <section className={styles.section}>
              <div className={styles.sectionHeader}>
                <h2 className={styles.sectionTitle}>
                  {isToday ? "Today's Meals" : `Meals on ${selectedDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
                </h2>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  {dateLoading && (
                    <span className={styles.loadingPill}>Updating...</span>
                  )}
                  {summary?.meal_count > 0 && (
                    <span className={styles.mealCount}>
                      {summary.meal_count} meal{summary.meal_count !== 1 ? "s" : ""}
                    </span>
                  )}
                </div>
              </div>

              {summary?.meals?.length === 0 ? (
                <div className={styles.emptyState}>
                  <p className={styles.emptyText}>
                    {isToday ? "No meals logged yet today" : "No meals logged on this day"}
                  </p>
                  {isToday ? (
                    <div className={styles.emptyActions}>
                      <button
                        type="button"
                        className={styles.logFirstMealBtn}
                        onClick={() => handleTriggerMealLog(dynamicMeal.type)}
                      >
                        + {dynamicMeal.label}
                      </button>
                      <button
                        type="button"
                        className={styles.scanFirstMealBtn}
                        onClick={handleFloatingScanClick}
                      >
                        Scan Photo
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className={styles.mealsList}>
                  {summary?.meals?.map((meal) => (
                    <MealCard
                      key={meal.id}
                      meal={meal}
                      onDelete={isToday ? handleDeleteMeal : null}
                      onUpdateItemPortion={isToday ? handleUpdateItemPortion : null}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

      </div>

      {/* Floating Glowing Scan Food Photo FAB */}
      {hasGoalSet && isToday && (
        <FloatingScanButton
          onClick={handleFloatingScanClick}
          isLoading={submitting}
        />
      )}

      {/* Hard Paywall Pro Upgrade Modal */}
      <ProUpgradeModal
        isOpen={isPaywallOpen}
        onClose={closePaywall}
        daysRemaining={trialDaysRemaining}
        currentTier={isPro ? "pro" : "free"}
        onSuccess={() => {
          refreshSubscription();
          fetchSummary(selectedDate);
        }}
      />
    </main>
  );
}


