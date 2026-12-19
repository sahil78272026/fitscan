"use client";

import {
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import {
  getSuggestedMealPlans,
  loginWithEmail,
  selectMealPlan,
  updateUserGoals,
  verifyFirebaseToken,
} from "@/lib/api";
import {
  auth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  isFirebaseConfigured,
} from "@/lib/firebase";
import {
  ChevronLeftIcon,
  CloseIcon,
  GoogleBadgeIcon,
} from "@/components/ui/Icons";
import InAppBrowserBanner from "@/components/InAppBrowserBanner";
import styles from "./page.module.css";

const PENDING_ONBOARDING_KEY = "pending_onboarding_goals";
const PENDING_PLAN_SUMMARY_KEY = "pending_plan_summary";

function subscribeToStorage(callback) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}

function getPendingPlanSummarySnapshot() {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(PENDING_PLAN_SUMMARY_KEY);
  } catch {
    return null;
  }
}

function getServerSnapshot() {
  return null;
}

function isClientError(err) {
  const status = err?.status;
  return typeof status === "number" && status >= 400 && status < 500;
}

function ResetPasswordDialog({
  isOpen,
  email,
  loading,
  onClose,
  onConfirm,
}) {
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore in non-DOM test environments
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleBackdropClick = (e) => {
    if (loading) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const rect = dialog.getBoundingClientRect();
    const clickedOutside =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
    if (clickedOutside) {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (loading) {
          e.preventDefault();
          return;
        }
        onClose();
      }}
      onClick={handleBackdropClick}
    >
      <div className={styles.dialogCard}>
        <button
          type="button"
          className={styles.dialogCloseBtn}
          onClick={onClose}
          disabled={loading}
          aria-label="Close password reset dialog"
        >
          <CloseIcon size={16} />
        </button>

        <h1 id={titleId} className={styles.dialogTitle}>
          Reset / Set Password
        </h1>
        <p className={styles.dialogText}>
          Send a password setup link to <strong>{email}</strong>? If you
          originally signed up with Google, this link lets you set a password so
          you can also sign in with email and password.
        </p>

        <div className={styles.dialogActions}>
          <button
            type="button"
            className={styles.dialogCancelBtn}
            onClick={onClose}
            disabled={loading}
            autoFocus
          >
            Cancel
          </button>
          <button
            type="button"
            className={styles.dialogConfirmBtn}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? "Sending..." : "Send Link"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

function LoginFormContent({ initialSignUpParam, fromWelcome }) {
  const [isSignUp, setIsSignUp] = useState(initialSignUpParam);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState("");
  const [errorActionType, setErrorActionType] = useState(null);
  const [infoMessage, setInfoMessage] = useState("");
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetEmailTarget, setResetEmailTarget] = useState("");

  const { login, logout, isAuthenticated, loading: authLoading } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const isAuthInProgressRef = useRef(false);

  const pendingPlanRaw = useSyncExternalStore(
    subscribeToStorage,
    getPendingPlanSummarySnapshot,
    getServerSnapshot
  );

  const pendingPlanSummary = useMemo(() => {
    if (!pendingPlanRaw) return null;
    try {
      const parsed = JSON.parse(pendingPlanRaw);
      if (parsed && typeof parsed === "object" && Number(parsed.target) > 0) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }, [pendingPlanRaw]);

  useEffect(() => {
    if (!authLoading && isAuthenticated && !isAuthInProgressRef.current) {
      router.replace("/");
    }
  }, [authLoading, isAuthenticated, router]);

  const syncPendingOnboardingGoals = async () => {
    let pendingRaw = null;
    try {
      pendingRaw = localStorage.getItem(PENDING_ONBOARDING_KEY);
    } catch (readErr) {
      console.warn("Pending onboarding read error:", readErr);
      return { synced: false, sessionExpired: false };
    }
    if (!pendingRaw) return { synced: false, sessionExpired: false };

    let pendingGoals = null;
    try {
      pendingGoals = JSON.parse(pendingRaw);
    } catch {
      try {
        localStorage.removeItem(PENDING_ONBOARDING_KEY);
        localStorage.removeItem(PENDING_PLAN_SUMMARY_KEY);
      } catch {
        // Ignore cleanup errors
      }
      return { synced: false, sessionExpired: false };
    }

    if (
      !pendingGoals ||
      typeof pendingGoals !== "object" ||
      Array.isArray(pendingGoals)
    ) {
      try {
        localStorage.removeItem(PENDING_ONBOARDING_KEY);
        localStorage.removeItem(PENDING_PLAN_SUMMARY_KEY);
      } catch {
        // Ignore cleanup errors
      }
      return { synced: false, sessionExpired: false };
    }

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await updateUserGoals(pendingGoals);
        try {
          localStorage.removeItem(PENDING_ONBOARDING_KEY);
          localStorage.removeItem(PENDING_PLAN_SUMMARY_KEY);
        } catch {
          // Ignore cleanup errors
        }
        return { synced: true, sessionExpired: false };
      } catch (err) {
        const isExpired =
          err?.status === 401 || /session expired/i.test(err?.message || "");
        if (isExpired) {
          console.warn(
            "Session expired while syncing pending onboarding goals:",
            err
          );
          logout();
          return { synced: false, sessionExpired: true };
        }
        if (isClientError(err)) {
          console.warn("Discarding invalid pending onboarding goals:", err);
          try {
            localStorage.removeItem(PENDING_ONBOARDING_KEY);
            localStorage.removeItem(PENDING_PLAN_SUMMARY_KEY);
          } catch {
            // Ignore cleanup errors
          }
          return { synced: false, sessionExpired: false };
        }
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 400));
        } else {
          console.warn("Pending onboarding sync error after retry:", err);
        }
      }
    }

    showToast({
      type: "warning",
      title: "Plan Sync Incomplete",
      message:
        "You are signed in, but we could not sync your onboarding plan right now. You can update your goals in Profile.",
      duration: 5000,
    });
    return { synced: false, sessionExpired: false };
  };

  const completeLoginSession = async (authResponse) => {
    login(authResponse);
    const syncResult = await syncPendingOnboardingGoals();
    let hasToken = false;
    try {
      hasToken = Boolean(localStorage.getItem("fitscan_token"));
    } catch {
      hasToken = false;
    }

    if (syncResult?.sessionExpired || !hasToken) {
      logout();
      setError("Session expired. Please sign in again to save your plan.");
      return;
    }

    if (syncResult?.synced && !authResponse?.user?.selected_meal_plan) {
      getSuggestedMealPlans()
        .then((plansRes) => {
          const firstPlan = plansRes?.plans?.[0];
          return firstPlan ? selectMealPlan(firstPlan) : null;
        })
        .catch(() => {});
    }

    router.push("/");
  };

  const handleGoogleLogin = async () => {
    if (isAuthInProgressRef.current || googleLoading) return;
    isAuthInProgressRef.current = true;
    setLoading(true);
    setGoogleLoading(true);
    setError("");
    setErrorActionType(null);
    setInfoMessage("");

    try {
      if (isFirebaseConfigured() && auth) {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        const userCred = await signInWithPopup(auth, provider);
        const idToken = await userCred.user.getIdToken();
        const res = await verifyFirebaseToken(
          idToken,
          userCred.user.email,
          userCred.user.displayName,
          userCred.user.photoURL
        );
        await completeLoginSession(res);
      } else {
        if (process.env.NODE_ENV === "production") {
          setError(
            "Authentication service is unavailable. Please check your internet connection or app configuration."
          );
          return;
        }
        const res = await loginWithEmail(
          "demo@corecontrol.app",
          "CoreControl User"
        );
        await completeLoginSession(res);
      }
    } catch (err) {
      if (err?.code === "auth/popup-closed-by-user") {
        return;
      }
      console.error("Google sign in error:", err);
      setError(err?.message || "Failed to sign in with Google.");
    } finally {
      setLoading(false);
      setGoogleLoading(false);
      isAuthInProgressRef.current = false;
    }
  };

  const handleOpenForgotPassword = () => {
    const cleanEmail = email.trim().toLowerCase();
    setError("");
    setErrorActionType(null);
    setInfoMessage("");

    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError(
        "Please enter your email address in the field below first, then click Forgot password?"
      );
      return;
    }

    if (!isFirebaseConfigured() || !auth) {
      if (process.env.NODE_ENV === "production") {
        setError(
          "Authentication service is unavailable. Please check your internet connection or app configuration."
        );
        return;
      }
      setInfoMessage(
        "Password reset is simulated in dev mode. You can sign in directly."
      );
      return;
    }

    setResetEmailTarget(cleanEmail);
    setResetDialogOpen(true);
  };

  const handleSendPasswordReset = async (targetEmail) => {
    const cleanEmail = (targetEmail || email).trim().toLowerCase();
    if (!cleanEmail || !auth) return;
    setLoading(true);
    setError("");
    setErrorActionType(null);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setResetDialogOpen(false);
      setInfoMessage(
        `A password setup link has been sent to ${cleanEmail}. Check your email (including spam/promotions) to set or reset your password.`
      );
    } catch (err) {
      console.warn("Password reset error:", err);
      setResetDialogOpen(false);
      if (err?.code === "auth/user-not-found") {
        setError(
          "No account was found with this email. Please sign up or continue with Google."
        );
      } else if (err?.code === "auth/invalid-email") {
        setError("Please enter a valid email address.");
      } else {
        setError(err?.message || "Failed to send password reset email.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    setError("");
    setErrorActionType(null);
    setInfoMessage("");

    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!password || password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if (isAuthInProgressRef.current) return;
    isAuthInProgressRef.current = true;
    setLoading(true);

    try {
      if (isFirebaseConfigured() && auth) {
        let userCred;
        if (isSignUp) {
          userCred = await createUserWithEmailAndPassword(
            auth,
            cleanEmail,
            password
          );
        } else {
          userCred = await signInWithEmailAndPassword(
            auth,
            cleanEmail,
            password
          );
        }
        const idToken = await userCred.user.getIdToken();
        const res = await verifyFirebaseToken(
          idToken,
          cleanEmail,
          name.trim() || userCred.user.displayName || cleanEmail.split("@")[0],
          userCred.user.photoURL
        );
        await completeLoginSession(res);
      } else {
        if (process.env.NODE_ENV === "production") {
          setError(
            "Authentication service is unavailable. Please check your internet connection or app configuration."
          );
          return;
        }
        const res = await loginWithEmail(
          cleanEmail,
          name.trim() || cleanEmail.split("@")[0]
        );
        await completeLoginSession(res);
      }
    } catch (err) {
      console.error("Email auth error:", err);
      if (
        err?.code === "auth/invalid-credential" ||
        err?.code === "auth/wrong-password"
      ) {
        setError(
          "Invalid email or password. If you previously logged in with Google, you can set a password via email."
        );
        setErrorActionType("invalid_credential");
      } else if (err?.code === "auth/email-already-in-use") {
        setError(
          `An account with ${cleanEmail} already exists (for example, from Google Sign-In).`
        );
        setErrorActionType("email_in_use");
      } else if (err?.code === "auth/user-not-found") {
        setError(
          "No account found with this email. Please sign up or continue with Google."
        );
      } else if (err?.code === "auth/weak-password") {
        setError("Password should be at least 6 characters.");
      } else {
        setError(err?.message || "Authentication failed.");
      }
    } finally {
      setLoading(false);
      isAuthInProgressRef.current = false;
    }
  };

  const handleBack = () => {
    if (fromWelcome || pendingPlanSummary) {
      router.push("/welcome");
      return;
    }
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/welcome");
    }
  };

  const showBackButton = Boolean(fromWelcome || pendingPlanSummary);
  const isSubmitDisabled = loading || !email.trim() || !password;
  const firebaseActive = isFirebaseConfigured();

  return (
    <main className={styles.main}>
      <div className={styles.inner}>
        <InAppBrowserBanner />
        {showBackButton ? (
          <div className={styles.topNavBar}>
            <button
              type="button"
              onClick={handleBack}
              className={styles.backBtn}
              aria-label="Go back"
            >
              <ChevronLeftIcon size={18} />
              <span>Back</span>
            </button>
          </div>
        ) : null}

        <div className={styles.centerStack}>
          <div className={styles.brand}>
            <h1 className={styles.brandTitle}>CoreControl</h1>
            <p className={styles.brandSubtitle}>
              Intelligent Nutrition &amp; Fitness Tracking
            </p>
          </div>

          {pendingPlanSummary ? (
            <div className={styles.planReadyBanner}>
              <div className={styles.planReadyHeader}>
                <span className={styles.planReadyDot} aria-hidden="true" />
                <span className={styles.planReadyTitle}>
                  Your {Math.round(pendingPlanSummary.target).toLocaleString()}{" "}
                  kcal Plan is Ready
                </span>
              </div>
              <p className={styles.planReadySub}>
                {isSignUp
                  ? "Create your account below — we will save your targets and prepare your daily meals."
                  : "Sign in below to save your custom targets and prepare your daily meals."}
              </p>
            </div>
          ) : null}

          <div className={styles.card}>
            {error ? (
              <div className={styles.errorBanner} role="alert">
                <div>{error}</div>
                {errorActionType === "invalid_credential" ? (
                  <div className={styles.errorActionRow}>
                    <button
                      type="button"
                      className={styles.errorActionBtn}
                      onClick={handleOpenForgotPassword}
                    >
                      Set Password via Email
                    </button>
                  </div>
                ) : null}
                {errorActionType === "email_in_use" ? (
                  <div className={styles.errorActionRow}>
                    <button
                      type="button"
                      className={styles.errorActionBtn}
                      onClick={() => {
                        setIsSignUp(false);
                        setError("");
                        setErrorActionType(null);
                      }}
                    >
                      Sign In Instead
                    </button>
                    {firebaseActive && auth ? (
                      <button
                        type="button"
                        className={styles.errorActionBtn}
                        onClick={() => handleSendPasswordReset(email)}
                      >
                        Set Password via Email
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {infoMessage ? (
              <div className={styles.infoBanner} role="status">
                {infoMessage}
              </div>
            ) : null}

            <button
              type="button"
              className={styles.googleButton}
              onClick={handleGoogleLogin}
              disabled={loading}
              aria-busy={googleLoading || undefined}
            >
              {googleLoading ? (
                <>
                  <span className={styles.spinnerDark} aria-hidden="true" />
                  <span>Signing in with Google...</span>
                </>
              ) : (
                <>
                  <GoogleBadgeIcon size={20} />
                  <span>Continue with Google</span>
                </>
              )}
            </button>

            <div className={styles.dividerRow} aria-hidden="true">
              <div className={styles.dividerLine} />
              <span className={styles.dividerText}>OR</span>
              <div className={styles.dividerLine} />
            </div>

            <form onSubmit={handleEmailAuth} className={styles.form}>
              {isSignUp ? (
                <div className={styles.inputGroup}>
                  <label htmlFor="login-name" className={styles.label}>
                    Your Name
                  </label>
                  <input
                    id="login-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    enterKeyHint="next"
                    className={styles.input}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    disabled={loading}
                  />
                </div>
              ) : null}

              <div className={styles.inputGroup}>
                <label htmlFor="login-email" className={styles.label}>
                  Email Address
                </label>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  spellCheck={false}
                  autoCapitalize="none"
                  enterKeyHint="next"
                  className={styles.input}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  required
                  disabled={loading}
                />
              </div>

              <div className={styles.inputGroup}>
                <div className={styles.labelRow}>
                  <label htmlFor="login-password" className={styles.label}>
                    Password
                  </label>
                  {!isSignUp ? (
                    <button
                      type="button"
                      className={styles.forgotPasswordBtn}
                      onClick={handleOpenForgotPassword}
                      disabled={loading}
                    >
                      Forgot password?
                    </button>
                  ) : null}
                </div>
                <div className={styles.passwordWrap}>
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={
                      isSignUp ? "new-password" : "current-password"
                    }
                    enterKeyHint="done"
                    className={`${styles.input} ${styles.passwordInput}`}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    required
                    minLength={6}
                    disabled={loading}
                  />
                  <button
                    type="button"
                    className={styles.showPasswordBtn}
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    disabled={loading}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className={styles.submitBtn}
                disabled={isSubmitDisabled}
                aria-busy={loading || undefined}
              >
                {loading ? (
                  <>
                    <span className={styles.spinner} aria-hidden="true" />
                    <span>
                      {pendingPlanSummary
                        ? "Saving plan & creating meals..."
                        : isSignUp
                          ? "Creating account..."
                          : "Signing in..."}
                    </span>
                  </>
                ) : isSignUp ? (
                  "Create Account"
                ) : (
                  "Sign In"
                )}
              </button>
            </form>

            <button
              type="button"
              className={styles.switchBtn}
              onClick={() => {
                setIsSignUp((prev) => !prev);
                setError("");
                setErrorActionType(null);
                setInfoMessage("");
              }}
              disabled={loading}
            >
              <span>
                {isSignUp
                  ? "Already have an account?"
                  : "Don\u2019t have an account?"}
              </span>
              <span className={styles.switchHighlight}>
                {isSignUp ? "Sign In" : "Sign Up"}
              </span>
            </button>

            <p className={styles.devHint}>
              {firebaseActive
                ? "Secured with Firebase Auth"
                : "Dev mode active: instant local sign in"}
            </p>
          </div>
        </div>
      </div>

      <ResetPasswordDialog
        isOpen={resetDialogOpen}
        email={resetEmailTarget}
        loading={loading}
        onClose={() => setResetDialogOpen(false)}
        onConfirm={() => handleSendPasswordReset(resetEmailTarget)}
      />
    </main>
  );
}

function LoginPageWithSearchParams() {
  const searchParams = useSearchParams();
  const signupParam = searchParams.get("signup") === "1";
  const fromWelcome = searchParams.get("from") === "welcome";

  return (
    <LoginFormContent
      key={signupParam ? "signup" : "signin"}
      initialSignUpParam={signupParam}
      fromWelcome={fromWelcome}
    />
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main className={styles.main} />}>
      <LoginPageWithSearchParams />
    </Suspense>
  );
}
