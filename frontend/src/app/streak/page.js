"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useSubscription } from "@/hooks/useSubscription";
import { ScreenHeader } from "@/components/ui";
import AdherenceWidget from "@/components/AdherenceWidget";
import { getAdherenceStats } from "@/lib/api";
import styles from "./page.module.css";

export default function StreakPage() {
  const { isAuthenticated, loading: authLoading } = useAuth();
  const { hasAccess, handleApiError, openUpgradeModal } = useSubscription();
  const router = useRouter();

  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [authLoading, isAuthenticated, router]);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let ignore = false;
    async function loadStats() {
      try {
        const res = await getAdherenceStats();
        if (!ignore) {
          setStats(res);
        }
      } catch (err) {
        handleApiError(err);
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }
    loadStats();
    return () => {
      ignore = true;
    };
  }, [isAuthenticated, handleApiError]);

  if (authLoading || !isAuthenticated || loading) {
    return (
      <main className={styles.main}>
        <ScreenHeader
          title="Streak & Achievements"
          backHref="/"
          maxWidth="560px"
        />
        <div className={styles.loader}>
          <div className={styles.loaderSpinner} />
          <span>Loading Streak Stats...</span>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.main}>
      <ScreenHeader
        title="Streak & Achievements"
        backHref="/"
        maxWidth="560px"
      />

      <div className={styles.container}>
        {!hasAccess ? (
          <div className={styles.upgradeCard}>
            <div className={styles.upgradeTextCol}>
              <p className={styles.upgradeCardTitle}>
                Unlock Full Streak Tracking
              </p>
              <p className={styles.upgradeCardSub}>
                Subscribe to CoreControl Pro to log meals and keep your daily
                streak active.
              </p>
            </div>
            <button
              type="button"
              className={styles.upgradeCardBtn}
              onClick={() =>
                openUpgradeModal(
                  "Download the FitScan app on Google Play to log meals and keep your daily streak active."
                )
              }
            >
              Get App
            </button>
          </div>
        ) : null}

        <AdherenceWidget stats={stats} />
      </div>
    </main>
  );
}
