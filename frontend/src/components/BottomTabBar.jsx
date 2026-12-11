"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import {
  TodayTabIcon,
  MealsTabIcon,
  CoachTabIcon,
  ProgressTabIcon,
  ProfileTabIcon,
} from "@/components/ui/Icons";
import styles from "./BottomTabBar.module.css";

const HIDDEN_ROUTES = new Set([
  "/login",
  "/welcome",
  "/privacy",
  "/delete-account",
  "/scan",
  "/activity",
  "/streak",
]);

const TABS = [
  { href: "/", label: "Today", key: "today" },
  { href: "/meal-plan", label: "Meals", key: "meals" },
  { href: "/coach", label: "Coach", key: "coach", isCenterFab: true },
  { href: "/progress", label: "Progress", key: "progress" },
  { href: "/profile", label: "Profile", key: "profile" },
];

export default function BottomTabBar() {
  const pathname = usePathname() || "/";
  const { user, isAuthenticated, loading } = useAuth();

  const isHiddenRoute =
    HIDDEN_ROUTES.has(pathname) ||
    Array.from(HIDDEN_ROUTES).some((route) => route !== "/" && pathname.startsWith(`${route}/`));

  if (loading || !isAuthenticated || isHiddenRoute) {
    return null;
  }

  return (
    <div className={styles.dockWrapper}>
      <nav className={styles.bottomNav} aria-label="Bottom Navigation">
        {TABS.map((tab) => {
          const isActive =
            tab.href === "/" ? pathname === "/" : pathname.startsWith(tab.href);

          if (tab.isCenterFab) {
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`${styles.navItem} ${styles.coachItem}`}
                aria-current={isActive ? "page" : undefined}
              >
                <span
                  className={`${styles.coachFloatingBtn} ${
                    isActive ? styles.coachFloatingBtnActive : ""
                  }`}
                >
                  <CoachTabIcon size={23} color="#FFFFFF" />
                </span>
                <span
                  className={`${styles.navLabel} ${
                    isActive ? styles.navLabelActive : ""
                  }`}
                >
                  {tab.label}
                </span>
              </Link>
            );
          }

          const iconColor = isActive
            ? "var(--color-primary)"
            : "var(--color-text-secondary)";

          let iconEl = null;
          if (tab.key === "profile" && user?.avatar_url) {
            iconEl = (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={user.avatar_url}
                alt={user?.name ? `${user.name} avatar` : "Profile"}
                className={`${styles.profileAvatar} ${
                  isActive ? styles.profileAvatarActive : ""
                }`}
              />
            );
          } else if (tab.key === "today") {
            iconEl = <TodayTabIcon size={20} color={iconColor} />;
          } else if (tab.key === "meals") {
            iconEl = <MealsTabIcon size={20} color={iconColor} />;
          } else if (tab.key === "progress") {
            iconEl = <ProgressTabIcon size={20} color={iconColor} />;
          } else if (tab.key === "profile") {
            iconEl = <ProfileTabIcon size={20} color={iconColor} />;
          }

          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`${styles.navItem} ${isActive ? styles.navItemActive : ""}`}
              aria-current={isActive ? "page" : undefined}
            >
              <span
                className={`${styles.tabIconCapsule} ${
                  isActive ? styles.tabIconCapsuleActive : ""
                }`}
              >
                {iconEl}
              </span>
              <span
                className={`${styles.navLabel} ${
                  isActive ? styles.navLabelActive : ""
                }`}
              >
                {tab.label}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
