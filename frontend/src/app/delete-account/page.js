"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useAuth } from "@/context/AuthContext";
import { ChevronLeftIcon, CheckCircleIcon } from "@/components/ui/Icons";
import SafeActionModal from "@/components/SafeActionModal";
import { deleteAccount, requestPublicDataDeletion } from "@/lib/api";
import { auth, deleteUser } from "@/lib/firebase";
import styles from "./page.module.css";

export default function DeleteAccountPage() {
  const { user, isAuthenticated, logout } = useAuth();
  const [identifier, setIdentifier] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const [error, setError] = useState(null);

  const accountEmail = (user?.email || auth?.currentUser?.email || "").trim();

  // Authenticated user verified deletion via SafeActionModal
  const handleAuthDeleteConfirm = async ({ confirmation, email }) => {
    if (confirmation !== "DELETE") {
      throw new Error('Confirmation string must be "DELETE" in capital letters.');
    }
    const expectedEmail = accountEmail.toLowerCase();
    if (expectedEmail && (email || "").trim().toLowerCase() !== expectedEmail) {
      throw new Error("Entered email does not match your account email.");
    }

    setLoading(true);
    setError(null);
    try {
      let freshToken = null;
      if (auth && auth.currentUser) {
        try {
          freshToken = await auth.currentUser.getIdToken(true);
        } catch {
          // Proceed with stored session token
        }
      }

      const res = await deleteAccount(freshToken);

      if (auth?.currentUser) {
        try {
          await deleteUser(auth.currentUser);
        } catch (fbErr) {
          console.warn("Firebase Auth deletion error:", fbErr);
        }
      }

      setConfirmModalOpen(false);
      setStatusMessage(
        res?.message ||
          "Your account and all associated personal data have been permanently deleted."
      );
      setTimeout(() => {
        logout();
      }, 2500);
    } finally {
      setLoading(false);
    }
  };

  // Public unauthenticated request form
  const handlePublicSubmit = async (e) => {
    e.preventDefault();
    if (!identifier.trim()) {
      setError("Please enter your registered email address or phone number.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await requestPublicDataDeletion(
        identifier.trim(),
        reason.trim() || null
      );
      setStatusMessage(
        res?.message ||
          `Deletion request processed. All personal data associated with ${identifier.trim()} has been permanently purged.`
      );
      setIdentifier("");
      setReason("");
    } catch (err) {
      setError(
        err?.message ||
          "Failed to process request. Please contact privacy@corecontrol.fit directly."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className={styles.main}>
      <div className={styles.container}>
        {/* Navigation Header */}
        <header className={styles.header}>
          <Link href="/" className={styles.backBtn}>
            <ChevronLeftIcon size={16} />
            <span>Back to App</span>
          </Link>
          <div className={styles.brand}>
            <Image
              src="/corecontrol_logo.png"
              alt="CoreControl Logo"
              width={28}
              height={28}
              className={styles.logoImage}
            />
            <span className={styles.logoText}>CoreControl</span>
          </div>
        </header>

        {/* Hero Card */}
        <div className={styles.heroCard}>
          <span className={styles.badge}>Data Privacy &amp; Compliance</span>
          <h1 className={styles.title}>Account &amp; Data Deletion</h1>
          <p className={styles.subtitle}>
            In compliance with Apple App Store Guideline 5.1.1 and Google Play
            Store Data Safety Policies, you may permanently delete your account
            and all associated personal health data at any time.
          </p>
        </div>

        {/* What gets deleted */}
        <div className={styles.card}>
          <h2 className={styles.sectionTitle}>What Data Gets Deleted?</h2>
          <p className={styles.paragraph}>
            When you delete your account or submit a deletion request, we
            immediately and permanently erase all personal and health-related
            records from our database storage:
          </p>
          <ul className={styles.list}>
            <li className={styles.listItem}>
              <strong>User Account Profile:</strong> Your name, email address,
              phone number, and avatar image.
            </li>
            <li className={styles.listItem}>
              <strong>Food &amp; Nutrition Logs:</strong> All meal entries, AI
              food breakdowns, food photos captured with the scanner, and logged
              calorie/macro records.
            </li>
            <li className={styles.listItem}>
              <strong>Body Metrics &amp; Progress:</strong> Historical body
              weight logs, target weights, and start benchmarks.
            </li>
            <li className={styles.listItem}>
              <strong>Activity &amp; Step Counts:</strong> All daily pedometer
              logs and calories-burned estimates.
            </li>
            <li className={styles.listItem}>
              <strong>Preferences &amp; Meal Plans:</strong> Active meal plans,
              custom calorie targets, dietary constraints, and budget
              preferences.
            </li>
          </ul>

          <div className={styles.noticeBox}>
            <strong>Subscription Notice:</strong> Deleting your CoreControl
            account permanently removes all stored data on our servers. If you
            have an active CoreControl Pro subscription billed through Apple App
            Store (Apple ID) or Google Play Store, please cancel your
            subscription in your device&apos;s Store settings to prevent future
            renewals.
          </div>
        </div>

        {/* Success or Error Messages */}
        {statusMessage ? (
          <div className={styles.successAlert} role="status">
            <h3 className={styles.successTitle}>
              <CheckCircleIcon size={18} color="var(--color-primary)" />
              <span>Deletion Completed</span>
            </h3>
            <p className={styles.successText}>{statusMessage}</p>
          </div>
        ) : null}

        {error ? (
          <div className={styles.errorAlert} role="alert">
            {error}
          </div>
        ) : null}

        {/* Option A: If Logged In */}
        {isAuthenticated && user && !statusMessage ? (
          <div className={styles.card}>
            <h2 className={styles.sectionTitle}>
              Delete Your Logged-In Account
            </h2>
            <div className={styles.actionBox}>
              <h3 className={styles.actionBoxTitle}>
                Signed in as:{" "}
                {user.email || user.phone || user.name || "CoreControl User"}
              </h3>
              <p className={styles.paragraph}>
                Clicking the button below will open final verification to
                permanently delete your account and purge all personal data from
                our servers.
              </p>
              <button
                type="button"
                className={styles.deleteBtn}
                onClick={() => setConfirmModalOpen(true)}
                disabled={loading}
              >
                {loading
                  ? "Processing Deletion..."
                  : "Permanently Delete My Account & Data"}
              </button>
            </div>
          </div>
        ) : null}

        {/* Option B: Public Request Form for users who uninstalled the app */}
        {!statusMessage ? (
          <div className={styles.card}>
            <h2 className={styles.sectionTitle}>
              {isAuthenticated
                ? "Alternative: Request Deletion via Identifier"
                : "Request Account & Data Deletion"}
            </h2>
            <p className={styles.paragraph}>
              If you have already uninstalled the mobile app or cannot log in,
              enter your registered email address or phone number below to
              submit a deletion request:
            </p>

            <form onSubmit={handlePublicSubmit} className={styles.form}>
              <div className={styles.inputGroup}>
                <label htmlFor="delete-identifier" className={styles.label}>
                  Registered Email Address or Phone Number
                </label>
                <input
                  id="delete-identifier"
                  type="text"
                  required
                  placeholder="name@example.com or +919876543210"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className={styles.input}
                  disabled={loading}
                />
              </div>

              <div className={styles.inputGroup}>
                <label htmlFor="delete-reason" className={styles.label}>
                  Reason for Deletion (Optional)
                </label>
                <textarea
                  id="delete-reason"
                  placeholder="Tell us why you are leaving (optional)..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className={`${styles.input} ${styles.textarea}`}
                  disabled={loading}
                />
              </div>

              <button
                type="submit"
                className={styles.submitBtn}
                disabled={loading}
              >
                {loading ? "Submitting Request..." : "Submit Deletion Request"}
              </button>
            </form>
          </div>
        ) : null}

        {/* Contact info */}
        <p className={styles.footerContact}>
          Need assistance? You can also email us directly at{" "}
          <a
            href="mailto:privacy@corecontrol.fit"
            className={styles.contactLink}
          >
            privacy@corecontrol.fit
          </a>
          .
        </p>
      </div>

      <SafeActionModal
        visible={confirmModalOpen}
        onClose={() => setConfirmModalOpen(false)}
        onConfirm={handleAuthDeleteConfirm}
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
        requiresEmail={Boolean(accountEmail)}
        requiresPassword={false}
        userEmail={accountEmail}
        loading={loading}
      />
    </main>
  );
}
