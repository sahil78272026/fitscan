"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useSubscription } from "@/hooks/useSubscription";
import { ScreenHeader, Card, Button, Badge } from "@/components/ui";
import { ChevronRightIcon, CloseIcon } from "@/components/ui/Icons";
import GoalEditor from "@/components/GoalEditor";
import OnboardingWizard from "@/components/OnboardingWizard";
import MealPlanSelector from "@/components/MealPlanSelector";
import ConfirmPlanChangeModal from "@/components/ConfirmPlanChangeModal";
import SafeActionModal from "@/components/SafeActionModal";
import {
  getSettings,
  updateUserGoals,
  updateCalorieGoal,
  getSuggestedMealPlans,
  selectMealPlan,
  getWeightHistory,
  deleteAccount,
  resetUserData,
  listCoupons,
  createCoupon,
  cancelCoupon,
} from "@/lib/api";
import { auth, deleteUser } from "@/lib/firebase";
import styles from "./page.module.css";

const ADMIN_EMAIL = "sahil.garg78272026@gmail.com";

function parseSelectedPlan(rawSelectedPlan) {
  if (!rawSelectedPlan) return null;
  if (typeof rawSelectedPlan === "object") {
    return Object.keys(rawSelectedPlan).length > 0 ? rawSelectedPlan : null;
  }
  if (typeof rawSelectedPlan === "string") {
    try {
      const parsed = JSON.parse(rawSelectedPlan);
      return parsed &&
        typeof parsed === "object" &&
        Object.keys(parsed).length > 0
        ? parsed
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

function formatMembershipDateTime(isoStr) {
  if (!isoStr) return null;
  const parsed = new Date(isoStr);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function ProfilePage() {
  const { isAuthenticated, loading: authLoading, user, logout } = useAuth();
  const { showToast } = useToast();
  const {
    isPro,
    isTrialActive,
    isExpired,
    hasAccess,
    daysRemaining,
    hoursRemaining,
    trialDaysRemaining,
    subscriptionTier,
    subscriptionStatus,
    subscriptionExpiresAt,
    trialEndsAt,
    refreshSubscription,
    requireAccess,
    handleApiError,
    openPaywall,
  } = useSubscription();
  const router = useRouter();

  const [userSettings, setUserSettings] = useState(null);
  const [weightHistory, setWeightHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [planSelectorOpen, setPlanSelectorOpen] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [suggestedPlans, setSuggestedPlans] = useState(null);

  const [subscriptionModalOpen, setSubscriptionModalOpen] = useState(false);
  const [refreshingSub, setRefreshingSub] = useState(false);
  const [dangerZoneModalOpen, setDangerZoneModalOpen] = useState(false);
  const [deleteAccountModalOpen, setDeleteAccountModalOpen] = useState(false);
  const [resetDataModalOpen, setResetDataModalOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [resetting, setResetting] = useState(false);

  const isAdmin =
    (user?.email || "").trim().toLowerCase() === ADMIN_EMAIL;
  const [adminCoupons, setAdminCoupons] = useState([]);
  const [couponsLoading, setCouponsLoading] = useState(false);
  const [creatingCoupon, setCreatingCoupon] = useState(false);
  const [cancellingCouponId, setCancellingCouponId] = useState(null);
  const [couponCodeInput, setCouponCodeInput] = useState("");
  const [couponDiscountInput, setCouponDiscountInput] = useState("100");
  const [couponDurationInput, setCouponDurationInput] = useState("365");
  const [couponMaxUsesInput, setCouponMaxUsesInput] = useState("");
  const [couponValidUntilInput, setCouponValidUntilInput] = useState("");
  const [couponDescInput, setCouponDescInput] = useState("");

  const subDialogRef = useRef(null);
  const dangerDialogRef = useRef(null);
  const subTitleId = useId();
  const dangerTitleId = useId();
  const subPointerOutsideRef = useRef(false);
  const dangerPointerOutsideRef = useRef(false);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [authLoading, isAuthenticated, router]);

  const fetchSettings = useCallback(async () => {
    try {
      const settings = await getSettings();
      setUserSettings(settings);
    } catch (err) {
      if (!handleApiError(err)) {
        showToast("Failed to load profile settings", "error");
      }
    }
  }, [handleApiError, showToast]);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let ignore = false;
    async function loadInitialProfile() {
      try {
        const [settings, weightData] = await Promise.all([
          getSettings(),
          getWeightHistory(30).catch(() => null),
        ]);
        if (!ignore) {
          setUserSettings(settings);
          setWeightHistory(weightData);
        }
      } catch (err) {
        if (!ignore && !handleApiError(err)) {
          showToast("Failed to load profile settings", "error");
        }
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    loadInitialProfile();
    return () => {
      ignore = true;
    };
  }, [isAuthenticated, handleApiError, showToast]);

  useEffect(() => {
    if (!isAuthenticated || !isAdmin) return undefined;
    let ignore = false;
    async function loadAdminCoupons() {
      setCouponsLoading(true);
      try {
        const list = await listCoupons();
        if (!ignore && Array.isArray(list)) {
          setAdminCoupons(list);
        }
      } catch (err) {
        if (!ignore) {
          showToast(err?.message || "Failed to load coupons", "error");
        }
      } finally {
        if (!ignore) setCouponsLoading(false);
      }
    }
    loadAdminCoupons();
    return () => {
      ignore = true;
    };
  }, [isAuthenticated, isAdmin, showToast]);

  const handleCreateCoupon = async (e) => {
    e.preventDefault();
    const cleanCode = couponCodeInput.trim().toUpperCase();
    if (cleanCode.length < 2) {
      showToast("Coupon code must be at least 2 characters", "error");
      return;
    }
    const discount = Number.parseInt(couponDiscountInput, 10);
    if (!Number.isFinite(discount) || discount < 1 || discount > 100) {
      showToast("Discount must be between 1 and 100", "error");
      return;
    }
    const duration = Number.parseInt(couponDurationInput, 10);
    if (!Number.isFinite(duration) || duration < 1 || duration > 3650) {
      showToast("Duration must be between 1 and 3650 days", "error");
      return;
    }
    const maxUses = couponMaxUsesInput.trim()
      ? Number.parseInt(couponMaxUsesInput.trim(), 10)
      : null;
    if (maxUses !== null && (!Number.isFinite(maxUses) || maxUses < 1)) {
      showToast("Max uses must be a positive number", "error");
      return;
    }

    const validUntilIso = couponValidUntilInput.trim()
      ? new Date(`${couponValidUntilInput.trim()}T23:59:59Z`).toISOString()
      : null;

    setCreatingCoupon(true);
    try {
      const created = await createCoupon({
        code: cleanCode,
        description: couponDescInput.trim() || null,
        discount_percentage: discount,
        duration_days: duration,
        max_uses: maxUses,
        valid_until: validUntilIso,
        is_active: true,
      });
      setAdminCoupons((prev) => [created, ...prev]);
      setCouponCodeInput("");
      setCouponDescInput("");
      setCouponMaxUsesInput("");
      setCouponValidUntilInput("");
      showToast(`Coupon ${created.code} created`, "success");
    } catch (err) {
      showToast(err?.message || "Failed to create coupon", "error");
    } finally {
      setCreatingCoupon(false);
    }
  };

  const handleCancelCoupon = async (coupon) => {
    if (!coupon?.id || cancellingCouponId === coupon.id) return;
    setCancellingCouponId(coupon.id);
    try {
      const updated = await cancelCoupon(coupon.id);
      setAdminCoupons((prev) =>
        prev.map((item) => (item.id === coupon.id ? updated : item))
      );
      showToast(`Coupon ${coupon.code} cancelled`, "success");
    } catch (err) {
      showToast(err?.message || "Failed to cancel coupon", "error");
    } finally {
      setCancellingCouponId(null);
    }
  };

  useEffect(() => {
    const dialog = subDialogRef.current;
    if (!dialog) return;
    if (subscriptionModalOpen) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore in non-DOM test env
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [subscriptionModalOpen]);

  useEffect(() => {
    const dialog = dangerDialogRef.current;
    if (!dialog) return;
    if (dangerZoneModalOpen) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore in non-DOM test env
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [dangerZoneModalOpen]);

  const isOutsideDialog = (e, dialog) => {
    const rect = dialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  const handleOpenPlanSelector = () => {
    if (
      !requireAccess("Upgrade to CoreControl Pro to change your meal plan.")
    ) {
      return;
    }
    if (userSettings && userSettings.can_change_plan === false && !isPro) {
      const hours = userSettings.hours_until_next_plan_change || 1;
      showToast({
        type: "info",
        title: "Daily Meal Plan Limit",
        message: `Meal plans can be updated once every 24 hours. Next update available in ${hours} hour(s).`,
      });
      return;
    }
    setConfirmModalOpen(true);
  };

  const handleConfirmPlanChange = () => {
    setConfirmModalOpen(false);
    setSuggestedPlans(null);
    setPlanSelectorOpen(true);
  };

  const handleOpenWizard = () => {
    if (
      !requireAccess(
        "Upgrade to CoreControl Pro to customize your nutrition goals."
      )
    ) {
      return;
    }
    setWizardOpen(true);
  };

  const handleWizardComplete = async (goalData) => {
    try {
      const updatedSettings = await updateUserGoals(goalData);
      setUserSettings(updatedSettings);
      setWizardOpen(false);

      if (!hasAccess) {
        openPaywall("plan_change");
        return;
      }

      setPlanSelectorOpen(true);
      showToast({
        type: "success",
        title: "Goals Updated",
        message: "Generating tailored AI meal plans...",
      });

      const plansData = await getSuggestedMealPlans();
      setSuggestedPlans(plansData);
    } catch (err) {
      if (handleApiError(err)) {
        setWizardOpen(false);
        return;
      }
      showToast(err?.message || "Failed to save goals", "error");
    }
  };

  const handleSelectMealPlan = async (chosenPlan) => {
    try {
      const updated = await selectMealPlan(chosenPlan);
      setUserSettings(updated);
      setPlanSelectorOpen(false);
      showToast({
        type: "success",
        title: "Meal Plan Activated",
        message: chosenPlan?.title || "Active meal plan updated.",
      });
    } catch (err) {
      if (handleApiError(err)) {
        setPlanSelectorOpen(false);
        return;
      }
      showToast(err?.message || "Failed to activate meal plan", "error");
    }
  };

  const handleUpdateCalorieGoal = async (newGoal) => {
    if (
      !requireAccess("Upgrade to CoreControl Pro to customize calorie targets.")
    ) {
      return;
    }
    try {
      await updateCalorieGoal(newGoal);
      await fetchSettings();
      showToast({
        type: "success",
        title: "Target Updated",
        message: `Daily goal set to ${newGoal.toLocaleString()} kcal`,
      });
    } catch (err) {
      if (!handleApiError(err)) {
        showToast(err?.message || "Failed to update calorie goal", "error");
      }
    }
  };

  const handleRefreshMembership = async () => {
    if (refreshingSub) return;
    setRefreshingSub(true);
    try {
      const status = await refreshSubscription({ force: true });
      if (status) {
        showToast({
          type: "success",
          title: "Membership Synced",
          message: "Subscription status refreshed.",
        });
      } else {
        showToast("Could not verify membership status.", "warning");
      }
    } finally {
      setRefreshingSub(false);
    }
  };

  const handleConfirmDeleteAccount = async ({ confirmation, email }) => {
    if (confirmation !== "DELETE") {
      throw new Error('Confirmation string must be "DELETE" in capital letters.');
    }

    const expectedEmail = (
      user?.email ||
      auth?.currentUser?.email ||
      ""
    )
      .trim()
      .toLowerCase();
    if (expectedEmail && (email || "").trim().toLowerCase() !== expectedEmail) {
      throw new Error("Entered email does not match your account email.");
    }

    setDeleting(true);
    try {
      let freshToken = null;
      if (auth && auth.currentUser) {
        try {
          freshToken = await auth.currentUser.getIdToken(true);
        } catch {
          // Proceed with stored JWT
        }
      }

      await deleteAccount(freshToken);

      if (auth && auth.currentUser) {
        try {
          await deleteUser(auth.currentUser);
        } catch {
          // Backend profile already removed
        }
      }

      setDeleteAccountModalOpen(false);
      showToast({
        type: "success",
        title: "Account Deleted",
        message: "Your account and personal data have been permanently removed.",
      });
      logout();
      router.replace("/welcome");
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmResetData = async ({ confirmation, email }) => {
    if (confirmation !== "RESET") {
      throw new Error('Confirmation string must be "RESET" in capital letters.');
    }

    const expectedEmail = (
      user?.email ||
      auth?.currentUser?.email ||
      ""
    )
      .trim()
      .toLowerCase();
    if (expectedEmail && (email || "").trim().toLowerCase() !== expectedEmail) {
      throw new Error("Entered email does not match your account email.");
    }

    setResetting(true);
    try {
      let freshToken = null;
      if (auth && auth.currentUser) {
        try {
          freshToken = await auth.currentUser.getIdToken(true);
        } catch {
          // Proceed with stored JWT
        }
      }

      await resetUserData("all_logs", "RESET", freshToken);
      setResetDataModalOpen(false);
      showToast({
        type: "success",
        title: "Data Reset Successful",
        message: "All meal and weight logs have been cleared.",
      });
      await Promise.all([
        fetchSettings(),
        getWeightHistory(30)
          .then((w) => setWeightHistory(w))
          .catch(() => null),
      ]);
    } finally {
      setResetting(false);
    }
  };

  if (authLoading || !isAuthenticated || loading) {
    return (
      <main className={styles.main}>
        <ScreenHeader
          title="Profile & Goals"
          subtitle="Personal metrics & account"
        />
        <div className={styles.loader}>
          <div className={styles.loaderSpinner} />
          <span>Loading Profile...</span>
        </div>
      </main>
    );
  }

  const selectedPlan = parseSelectedPlan(userSettings?.selected_meal_plan);
  const selectedPlanTitle =
    selectedPlan?.title ||
    selectedPlan?.plan_name ||
    selectedPlan?.name ||
    (selectedPlan ? "Active Meal Plan" : null);

  const effectiveDays = Number(daysRemaining ?? trialDaysRemaining ?? 0);
  const effectiveHours = Number(hoursRemaining ?? 0);

  const shortTrialBadgeText =
    effectiveDays > 0
      ? `Free Trial: ${effectiveDays} day${effectiveDays === 1 ? "" : "s"} remaining`
      : effectiveHours > 0
        ? `Free Trial: ${effectiveHours} hour${effectiveHours === 1 ? "" : "s"} remaining`
        : "Free Trial: <1h remaining";

  const trialCountdownDetail =
    effectiveDays > 0
      ? `${effectiveDays} day${effectiveDays === 1 ? "" : "s"} remaining (${effectiveHours}h left)`
      : effectiveHours > 0
        ? `${effectiveHours} hour${effectiveHours === 1 ? "" : "s"} remaining`
        : "Less than 1 hour remaining";

  const tierKey = (subscriptionTier || "").toLowerCase();
  const formattedTierLabel = isPro
    ? tierKey === "pro_annual" || tierKey === "annual"
      ? "Pro Annual"
      : tierKey === "pro_monthly" || tierKey === "monthly"
        ? "Pro Monthly"
        : "CoreControl Pro"
    : isTrialActive
      ? "Free Trial"
      : "Expired";

  const formattedStatusLabel = isPro
    ? subscriptionStatus === "canceled_grace"
      ? "Active (Grace Period)"
      : subscriptionStatus === "active_coupon"
        ? "Promo Access Active"
        : "Web Pro Active"
    : isTrialActive
      ? "7-Day Free Trial Active"
      : isExpired
        ? "7-Day Free Trial Expired"
        : "Membership Pending";

  const activeExpiryIso = isPro ? subscriptionExpiresAt : trialEndsAt;
  const formattedExpiryDate = formatMembershipDateTime(activeExpiryIso);
  const formattedStartedDate = formatMembershipDateTime(user?.created_at);
  const effectiveWillRenew = isPro
    ? subscriptionStatus !== "canceled_grace" &&
      subscriptionStatus !== "active_coupon"
    : false;
  const expiryLabel = !isPro
    ? "Trial Ends"
    : effectiveWillRenew
      ? "Active Till / Renews"
      : "Active Till";

  const currentWeightVal =
    weightHistory?.current_weight !== null &&
    weightHistory?.current_weight !== undefined
      ? `${weightHistory.current_weight} kg`
      : userSettings?.weight_kg
        ? `${userSettings.weight_kg} kg`
        : "Not Set";

  const accountEmail = user?.email || auth?.currentUser?.email || "";

  return (
    <main className={styles.main}>
      <ScreenHeader
        title="Profile & Goals"
        subtitle="Personal metrics & account"
      />

      {/* Onboarding Wizard Modal */}
      {wizardOpen ? (
        <OnboardingWizard
          isOpen={wizardOpen}
          initialSettings={userSettings}
          onComplete={handleWizardComplete}
          onCancel={() => setWizardOpen(false)}
          onClose={() => setWizardOpen(false)}
        />
      ) : null}

      {/* Confirm Meal Plan Change Alert Modal */}
      <ConfirmPlanChangeModal
        isOpen={confirmModalOpen}
        onClose={() => setConfirmModalOpen(false)}
        onConfirm={handleConfirmPlanChange}
        currentPlan={selectedPlan}
      />

      {/* AI Meal Plan Selector Modal */}
      {planSelectorOpen ? (
        <MealPlanSelector
          isOpen={planSelectorOpen}
          initialPlans={suggestedPlans}
          userGoals={userSettings}
          onSelectPlan={handleSelectMealPlan}
          onBackToWizard={() => {
            setPlanSelectorOpen(false);
            setWizardOpen(true);
          }}
          onClose={() => setPlanSelectorOpen(false)}
        />
      ) : null}

      <div className={styles.container}>
        {/* User Card */}
        <Card variant="default" padding="md" className={styles.userCard}>
          <div className={styles.avatar}>
            {user?.avatar_url ? (
              <Image
                unoptimized
                src={user.avatar_url}
                alt={user?.name ? `${user.name} avatar` : "User avatar"}
                width={48}
                height={48}
                className={styles.avatarImage}
              />
            ) : (
              <span className={styles.avatarText}>
                {(user?.name || user?.email || user?.phone || "U")[0].toUpperCase()}
              </span>
            )}
          </div>

          <div className={styles.userInfo}>
            <div className={styles.userHeaderRow}>
              <h2 className={styles.userName}>
                {user?.name || "CoreControl User"}
              </h2>
              {isPro ? (
                <span className={styles.proCrownBadge}>PRO</span>
              ) : null}
            </div>
            <p className={styles.userPhone}>
              {user?.email || user?.phone || "Account Active"}
            </p>

            {!isPro ? (
              <div className={styles.subStatusRow}>
                <span
                  className={`${styles.subBadge} ${
                    isTrialActive
                      ? styles.subBadgeTrial
                      : styles.subBadgeExpired
                  }`}
                >
                  {isTrialActive ? shortTrialBadgeText : "Trial Expired"}
                </span>

                <button
                  type="button"
                  className={styles.upgradeBtnTrigger}
                  onClick={() =>
                    openPaywall(
                      "Download the FitScan app on Google Play for a more personalized experience."
                    )
                  }
                >
                  <span>Get App</span>
                  <ChevronRightIcon size={12} color="#FFFFFF" />
                </button>
              </div>
            ) : null}
          </div>
        </Card>

        {/* Compact Subscription & Billing Trigger Card */}
        <button
          type="button"
          onClick={() => setSubscriptionModalOpen(true)}
          aria-label="View Subscription and Billing Details"
          className={styles.billingCompactCard}
        >
          <div className={styles.billingCompactLeft}>
            <div className={styles.billingCompactTitleRow}>
              <span className={styles.billingTitle}>
                Subscription &amp; Billing
              </span>
              <span
                className={`${styles.billingTierPill} ${
                  isPro
                    ? styles.billingTierPillPro
                    : isTrialActive
                      ? styles.billingTierPillTrial
                      : styles.billingTierPillExpired
                }`}
              >
                {formattedTierLabel}
              </span>
            </div>
            <p className={styles.billingStatusLine}>
              {formattedStatusLabel}
              {formattedExpiryDate
                ? ` · ${expiryLabel}: ${formattedExpiryDate}`
                : ""}
            </p>
          </div>
          <span className={styles.billingCompactChevron}>
            <span>Details</span>
            <ChevronRightIcon size={14} color="var(--color-primary)" />
          </span>
        </button>

        {isAdmin ? (
          <Card variant="default" padding="md" className={styles.adminCouponCard}>
            <div className={styles.adminCouponHeader}>
              <div>
                <h3 className={styles.adminCouponTitle}>Admin Coupon Manager</h3>
                <p className={styles.adminCouponSub}>
                  Create promo codes users can redeem in the app or web gate.
                </p>
              </div>
              <Badge label="Admin" variant="primary" size="sm" />
            </div>

            <form className={styles.adminCouponForm} onSubmit={handleCreateCoupon}>
              <div className={styles.adminCouponGrid}>
                <label className={styles.adminField}>
                  <span>Code</span>
                  <input
                    type="text"
                    value={couponCodeInput}
                    onChange={(e) =>
                      setCouponCodeInput(e.target.value.toUpperCase())
                    }
                    placeholder="e.g. FIT100"
                    maxLength={50}
                    required
                  />
                </label>

                <label className={styles.adminField}>
                  <span>Discount (%)</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={couponDiscountInput}
                    onChange={(e) => setCouponDiscountInput(e.target.value)}
                    required
                  />
                </label>

                <label className={styles.adminField}>
                  <span>Duration (days)</span>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={couponDurationInput}
                    onChange={(e) => setCouponDurationInput(e.target.value)}
                    required
                  />
                </label>

                <label className={styles.adminField}>
                  <span>Max Uses (optional)</span>
                  <input
                    type="number"
                    min={1}
                    value={couponMaxUsesInput}
                    onChange={(e) => setCouponMaxUsesInput(e.target.value)}
                    placeholder="Unlimited"
                  />
                </label>

                <label className={styles.adminField}>
                  <span>Valid Until (optional)</span>
                  <input
                    type="date"
                    value={couponValidUntilInput}
                    onChange={(e) => setCouponValidUntilInput(e.target.value)}
                  />
                </label>

                <label className={styles.adminField}>
                  <span>Description (optional)</span>
                  <input
                    type="text"
                    value={couponDescInput}
                    onChange={(e) => setCouponDescInput(e.target.value)}
                    placeholder="Launch promo"
                    maxLength={255}
                  />
                </label>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="md"
                fullWidth
                loading={creatingCoupon}
              >
                Create Coupon
              </Button>
            </form>

            <div className={styles.adminCouponList}>
              <p className={styles.adminCouponListTitle}>
                Existing Coupons ({adminCoupons.length})
              </p>
              {couponsLoading ? (
                <p className={styles.adminCouponEmpty}>Loading coupons...</p>
              ) : adminCoupons.length === 0 ? (
                <p className={styles.adminCouponEmpty}>No coupons created yet.</p>
              ) : (
                <div className={styles.adminCouponItems}>
                  {adminCoupons.map((c) => (
                    <div key={c.id} className={styles.adminCouponItem}>
                      <div className={styles.adminCouponItemTop}>
                        <div className={styles.adminCouponCodeGroup}>
                          <span className={styles.adminCouponCode}>{c.code}</span>
                          <span
                            className={
                              c.is_active
                                ? styles.adminCouponStatusActive
                                : styles.adminCouponStatusInactive
                            }
                          >
                            {c.is_active ? "Active" : "Cancelled"}
                          </span>
                        </div>
                        <div className={styles.adminCouponActions}>
                          <span className={styles.adminCouponMeta}>
                            {c.discount_percentage}% OFF · {c.duration_days}d ·{" "}
                            {c.times_used}/{c.max_uses ?? "∞"} uses
                          </span>
                          {c.is_active ? (
                            <button
                              type="button"
                              className={styles.adminCouponCancelBtn}
                              onClick={() => handleCancelCoupon(c)}
                              disabled={cancellingCouponId === c.id}
                            >
                              {cancellingCouponId === c.id
                                ? "Cancelling..."
                                : "Cancel"}
                            </button>
                          ) : null}
                        </div>
                      </div>
                      {c.description ? (
                        <p className={styles.adminCouponDesc}>{c.description}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        ) : null}

        {/* Active Selected Meal Plan Card */}
        <Card variant="highlight" padding="md" className={styles.activePlanCard}>
          <div className={styles.planBadgeRow}>
            <Badge label="Active Meal Plan" variant="primary" size="sm" />
            {userSettings?.can_change_plan === false ? (
              <Badge
                label={`Cooldown: ${userSettings.hours_until_next_plan_change || 1}h left`}
                variant="warning"
                size="sm"
              />
            ) : null}
          </div>

          <h3 className={styles.planTitle}>
            {selectedPlanTitle || "No Meal Plan Selected"}
          </h3>
          <p className={styles.planTagline}>
            {selectedPlan?.tagline ||
              "Set your physical metrics to generate AI daily meal plans"}
          </p>

          {selectedPlan ? (
            <div className={styles.macroPills}>
              <Badge
                label={`${
                  userSettings?.calorie_goal ||
                  selectedPlan.daily_calories ||
                  selectedPlan.total_calories ||
                  0
                } kcal`}
                variant="neutral"
                size="sm"
              />
              <Badge
                label={`P: ${
                  userSettings?.protein_goal ||
                  selectedPlan.protein_g ||
                  selectedPlan.total_protein ||
                  0
                }g`}
                variant="protein"
                size="sm"
              />
              <Badge
                label={`C: ${
                  userSettings?.carbs_goal ||
                  selectedPlan.carbs_g ||
                  selectedPlan.total_carbs ||
                  0
                }g`}
                variant="carbs"
                size="sm"
              />
              <Badge
                label={`F: ${
                  userSettings?.fat_goal ||
                  selectedPlan.fat_g ||
                  selectedPlan.total_fat ||
                  0
                }g`}
                variant="fat"
                size="sm"
              />
            </div>
          ) : null}

          <div className={styles.actionBtnStack}>
            {selectedPlan ? (
              <Link href="/meal-plan" className={styles.planScheduleLink}>
                <span>View Full Meal Plan Schedule</span>
                <ChevronRightIcon size={16} color="#FFFFFF" />
              </Link>
            ) : null}

            <Button
              variant={selectedPlan ? "secondary" : "primary"}
              size="md"
              fullWidth
              onClick={handleOpenPlanSelector}
            >
              {selectedPlan
                ? userSettings?.can_change_plan === false
                  ? `Change Plan (${userSettings.hours_until_next_plan_change || 1}h cooldown)`
                  : "Change AI Meal Plan"
                : "Generate AI Meal Plans"}
            </Button>

            <Button
              variant="outline"
              size="md"
              fullWidth
              onClick={handleOpenWizard}
            >
              Re-run Onboarding &amp; Goals
            </Button>
          </div>
        </Card>

        {/* Personal Metrics Grid */}
        <section>
          <h3 className={styles.sectionTitle}>
            Personal Metrics &amp; Preferences
          </h3>
          <div className={styles.metricsGrid}>
            <Card variant="elevated" padding="sm" className={styles.metricCard}>
              <span className={styles.metricLabel}>Goal Type</span>
              <span className={styles.metricValue}>
                {(userSettings?.goal_type || "fat_loss")
                  .replace(/_/g, " ")
                  .toUpperCase()}
              </span>
            </Card>

            <Card variant="elevated" padding="sm" className={styles.metricCard}>
              <span className={styles.metricLabel}>Diet Type</span>
              <span className={styles.metricValue}>
                {(userSettings?.diet_type || "veg")
                  .replace(/_/g, " ")
                  .toUpperCase()}
              </span>
            </Card>

            <Card variant="elevated" padding="sm" className={styles.metricCard}>
              <span className={styles.metricLabel}>Budget Tier</span>
              <span className={styles.metricValue}>
                {(userSettings?.budget_tier || "moderate")
                  .replace(/_/g, " ")
                  .toUpperCase()}
              </span>
            </Card>

            <Card variant="elevated" padding="sm" className={styles.metricCard}>
              <span className={styles.metricLabel}>Current Weight</span>
              <span className={styles.metricValue}>{currentWeightVal}</span>
            </Card>

            <Card variant="elevated" padding="sm" className={styles.metricCard}>
              <span className={styles.metricLabel}>Height</span>
              <span className={styles.metricValue}>
                {userSettings?.height_cm
                  ? `${userSettings.height_cm} cm`
                  : "Not Set"}
              </span>
            </Card>

            <Card variant="elevated" padding="sm" className={styles.metricCard}>
              <span className={styles.metricLabel}>Activity</span>
              <span className={styles.metricValue}>
                {(userSettings?.activity_level || "moderate")
                  .replace(/_/g, " ")
                  .toUpperCase()}
              </span>
            </Card>
          </div>
        </section>

        {/* Quick Calorie Goal Target */}
        <section>
          <h3 className={styles.sectionTitle}>Quick Calorie Goal Target</h3>
          <Card variant="default" padding="md">
            <GoalEditor
              currentGoal={userSettings?.calorie_goal || 2000}
              onUpdate={handleUpdateCalorieGoal}
            />
          </Card>
        </section>

        {/* Account Session & Management */}
        <section className={styles.accountSection}>
          <Button
            variant="secondary"
            size="md"
            fullWidth
            onClick={() => {
              logout();
              router.replace("/welcome");
            }}
          >
            Logout of Account
          </Button>

          <button
            type="button"
            className={styles.dangerZoneTrigger}
            onClick={() => setDangerZoneModalOpen(true)}
          >
            Data &amp; Account Options (Danger Zone)
          </button>
        </section>
      </div>

      {/* Subscription & Billing Details Dialog */}
      <dialog
        ref={subDialogRef}
        className={styles.modalDialog}
        aria-labelledby={subTitleId}
        onCancel={() => setSubscriptionModalOpen(false)}
        onPointerDown={(e) => {
          const dialog = subDialogRef.current;
          subPointerOutsideRef.current = Boolean(
            dialog && isOutsideDialog(e, dialog)
          );
        }}
        onPointerUp={(e) => {
          const dialog = subDialogRef.current;
          if (
            subPointerOutsideRef.current &&
            dialog &&
            isOutsideDialog(e, dialog)
          ) {
            setSubscriptionModalOpen(false);
          }
          subPointerOutsideRef.current = false;
        }}
      >
        {subscriptionModalOpen ? (
          <div className={styles.subModalCard}>
            <div className={styles.modalHeader}>
              <div className={styles.modalTitleWrap}>
                <h1 id={subTitleId} className={styles.modalTitle}>
                  Subscription &amp; Billing
                </h1>
                <p className={styles.modalSubtitle}>
                  Membership status and renewal timeline
                </p>
              </div>
              <button
                type="button"
                className={styles.modalCloseBtn}
                onClick={() => setSubscriptionModalOpen(false)}
                aria-label="Close subscription details"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <div className={styles.billingMetaBox}>
              <div className={styles.billingMetaRow}>
                <span className={styles.billingMetaLabel}>Plan</span>
                <span className={styles.billingMetaValue}>
                  {formattedTierLabel}
                </span>
              </div>
              <div className={styles.billingMetaRow}>
                <span className={styles.billingMetaLabel}>Status</span>
                <span className={styles.billingMetaValue}>
                  {formattedStatusLabel}
                </span>
              </div>
              {isTrialActive && !isPro ? (
                <div className={styles.billingMetaRow}>
                  <span className={styles.billingMetaLabel}>
                    Trial Remaining
                  </span>
                  <span className={styles.billingMetaValue}>
                    {trialCountdownDetail}
                  </span>
                </div>
              ) : null}
              {formattedStartedDate ? (
                <div className={styles.billingMetaRow}>
                  <span className={styles.billingMetaLabel}>Member Since</span>
                  <span className={styles.billingMetaValue}>
                    {formattedStartedDate}
                  </span>
                </div>
              ) : null}
              {formattedExpiryDate ? (
                <div className={styles.billingMetaRow}>
                  <span className={styles.billingMetaLabel}>{expiryLabel}</span>
                  <span className={styles.billingMetaValue}>
                    {formattedExpiryDate}
                  </span>
                </div>
              ) : null}
            </div>

            <div className={styles.billingActionsColumn}>
              {!isPro ? (
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  onClick={() => {
                    setSubscriptionModalOpen(false);
                    openPaywall(
                      "Download the FitScan app on Google Play to continue or upgrade."
                    );
                  }}
                >
                  Download FitScan App
                </Button>
              ) : null}

              <Button
                variant="outline"
                size="md"
                fullWidth
                loading={refreshingSub}
                onClick={handleRefreshMembership}
              >
                Refresh Membership Status
              </Button>

              <Button
                variant="secondary"
                size="md"
                fullWidth
                autoFocus
                onClick={() => setSubscriptionModalOpen(false)}
              >
                Close
              </Button>
            </div>
          </div>
        ) : null}
      </dialog>

      {/* Danger Zone Management Dialog */}
      <dialog
        ref={dangerDialogRef}
        className={styles.modalDialog}
        aria-labelledby={dangerTitleId}
        onCancel={() => setDangerZoneModalOpen(false)}
        onPointerDown={(e) => {
          const dialog = dangerDialogRef.current;
          dangerPointerOutsideRef.current = Boolean(
            dialog && isOutsideDialog(e, dialog)
          );
        }}
        onPointerUp={(e) => {
          const dialog = dangerDialogRef.current;
          if (
            dangerPointerOutsideRef.current &&
            dialog &&
            isOutsideDialog(e, dialog)
          ) {
            setDangerZoneModalOpen(false);
          }
          dangerPointerOutsideRef.current = false;
        }}
      >
        {dangerZoneModalOpen ? (
          <div className={styles.dangerModalCard}>
            <div className={styles.modalHeader}>
              <div className={styles.modalTitleWrap}>
                <h1 id={dangerTitleId} className={styles.modalTitle}>
                  Data &amp; Account Options
                </h1>
                <p className={styles.modalSubtitle}>
                  Manage sensitive data operations and permanent account
                  deletion.
                </p>
              </div>
              <button
                type="button"
                className={styles.modalCloseBtn}
                onClick={() => setDangerZoneModalOpen(false)}
                aria-label="Close danger zone options"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <div className={styles.dangerActionBlock}>
              <h2 className={styles.dangerActionTitle}>
                Reset Personal Activity Logs
              </h2>
              <p className={styles.dangerActionDesc}>
                Clear all meal logs and weight history while keeping your login
                and profile active.
              </p>
              <Button
                variant="outline"
                size="md"
                fullWidth
                loading={resetting}
                onClick={() => {
                  setDangerZoneModalOpen(false);
                  setResetDataModalOpen(true);
                }}
                className={styles.resetLogsBtn}
              >
                Reset Personal Activity Logs
              </Button>
            </div>

            <div className={styles.dangerDivider} />

            <div className={styles.dangerActionBlock}>
              <h2 className={styles.dangerActionTitleDanger}>
                Delete Account &amp; All Data
              </h2>
              <p className={styles.dangerActionDesc}>
                Permanently erases your user profile, meal photos, weights, and
                health metrics. This action is irreversible.
              </p>
              <Button
                variant="subtleDanger"
                size="md"
                fullWidth
                loading={deleting}
                onClick={() => {
                  setDangerZoneModalOpen(false);
                  setDeleteAccountModalOpen(true);
                }}
              >
                Delete Account &amp; All Data
              </Button>
            </div>

            <Button
              variant="secondary"
              size="md"
              fullWidth
              autoFocus
              onClick={() => setDangerZoneModalOpen(false)}
              className={styles.dangerDismissBtn}
            >
              Close
            </Button>
          </div>
        ) : null}
      </dialog>

      {/* Account Deletion SafeActionModal */}
      <SafeActionModal
        visible={deleteAccountModalOpen}
        onClose={() => setDeleteAccountModalOpen(false)}
        onConfirm={handleConfirmDeleteAccount}
        title="Permanently Delete Account"
        description="This will permanently delete your account, authentication identity, and all personal records. This action is irreversible."
        itemizedWarnings={[
          "All meal photos, nutrition logs, and food item breakdowns",
          "All weight logs, trajectory records, and trend curves",
          "Custom calorie and macro goals, and AI-generated meal plans",
          "Your authentication account and profile data will be permanently removed",
        ]}
        requiredKeyword="DELETE"
        confirmButtonText="Permanently Delete Account"
        requiresEmail={true}
        requiresPassword={false}
        userEmail={accountEmail}
        loading={deleting}
      />

      {/* Bulk Data Reset SafeActionModal */}
      <SafeActionModal
        visible={resetDataModalOpen}
        onClose={() => setResetDataModalOpen(false)}
        onConfirm={handleConfirmResetData}
        title="Reset Personal Activity Logs"
        description="This will wipe your selected activity logs and restart your history from scratch. Your account and login credentials will remain active."
        itemizedWarnings={[
          "All logged meals, recipes, and food breakdown entries",
          "All weight entries and trend trajectory history",
          "Note: Your account profile, login, and goals will be preserved",
        ]}
        requiredKeyword="RESET"
        confirmButtonText="Reset Log History"
        requiresEmail={true}
        requiresPassword={false}
        userEmail={accountEmail}
        loading={resetting}
      />
    </main>
  );
}
