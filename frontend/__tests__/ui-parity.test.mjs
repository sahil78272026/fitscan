import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, "..");
const SRC_DIR = path.join(FRONTEND_DIR, "src");
const requireFromFrontend = createRequire(path.join(FRONTEND_DIR, "package.json"));

const EMOJI_OR_DINGBAT_RE =
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;

const FORBIDDEN_COACH_PATTERNS = [
  /AI Health Coach/i,
  /Health Coach/i,
  /AI Nutrition Coach/i,
  /CoachSparkIcon/,
  /CoachTabIcon/,
  /\bcoaching\b/i,
];

function readSrc(relPath) {
  return fs.readFileSync(path.join(SRC_DIR, relPath), "utf8");
}

function createCssProxy() {
  return new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === "__esModule") return false;
        return typeof prop === "string" ? prop : "";
      },
    }
  );
}

function resolveSrcFile(relWithoutExt) {
  const candidates = [
    relWithoutExt,
    `${relWithoutExt}.jsx`,
    `${relWithoutExt}.js`,
    path.join(relWithoutExt, "index.jsx"),
    path.join(relWithoutExt, "index.js"),
  ];
  for (const candidate of candidates) {
    const abs = path.join(SRC_DIR, candidate);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      return candidate;
    }
  }
  return null;
}

/**
 * Transpiles a JSX/JS React file via TypeScript and executes it in a sandboxed
 * CommonJS context with explicit module mocks for SSR markup verification.
 */
function loadComponentModule(relPath, customMocks = {}) {
  const fullPath = path.join(SRC_DIR, relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      allowJs: true,
    },
  });

  const moduleObj = { exports: {} };
  const cssProxy = createCssProxy();

  const localRequire = (specifier) => {
    if (Object.prototype.hasOwnProperty.call(customMocks, specifier)) {
      return customMocks[specifier];
    }
    if (specifier.endsWith(".module.css") || specifier.endsWith(".css")) {
      return cssProxy;
    }
    if (specifier === "react") {
      return React;
    }
    if (specifier === "react/jsx-runtime") {
      return requireFromFrontend("react/jsx-runtime");
    }
    if (
      specifier === "@/components/MotionLoader" ||
      specifier === "@/components/MotionLoader.jsx"
    ) {
      return loadComponentModule("components/MotionLoader.jsx", customMocks);
    }
    if (
      specifier === "@/components/MotionProBadge" ||
      specifier === "@/components/MotionProBadge.jsx"
    ) {
      return loadComponentModule("components/MotionProBadge.jsx", customMocks);
    }
    if (specifier.startsWith("@/motion/")) {
      const resolved = resolveSrcFile(specifier.slice(2));
      if (resolved) {
        return loadComponentModule(resolved, customMocks);
      }
    }
    if (specifier.startsWith("@/lib/")) {
      const libRel = specifier.slice(2); // "lib/..."
      const resolved = resolveSrcFile(libRel);
      return loadPlainEsmAsCjs(resolved || (libRel.endsWith(".js") ? libRel : `${libRel}.js`), customMocks);
    }
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const absTarget = path.resolve(path.dirname(fullPath), specifier);
      if (absTarget.startsWith(SRC_DIR)) {
        const relTarget = path.relative(SRC_DIR, absTarget);
        const resolved = resolveSrcFile(relTarget);
        if (resolved) {
          return loadComponentModule(resolved, customMocks);
        }
      }
    }
    return requireFromFrontend(specifier);
  };

  vm.runInNewContext(
    `(function(exports, require, module, __filename, __dirname) {\n${outputText}\n})`,
    {
      console,
      process,
      URL,
      URLSearchParams,
      Map,
      Set,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    },
    { filename: fullPath }
  )(
    moduleObj.exports,
    localRequire,
    moduleObj,
    fullPath,
    path.dirname(fullPath)
  );

  return moduleObj.exports;
}

function loadPlainEsmAsCjs(relPath, customMocks = {}) {
  const fullPath = path.join(SRC_DIR, relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      allowJs: true,
      esModuleInterop: true,
    },
  });
  const moduleObj = { exports: {} };
  const localRequire = (specifier) => {
    if (Object.prototype.hasOwnProperty.call(customMocks, specifier)) {
      return customMocks[specifier];
    }
    if (specifier.startsWith("@/lib/")) {
      const resolved = resolveSrcFile(specifier.slice(2));
      if (resolved) {
        return loadPlainEsmAsCjs(resolved, customMocks);
      }
    }
    return requireFromFrontend(specifier);
  };
  vm.runInNewContext(
    `(function(exports, require, module) {\n${outputText}\n})`,
    { console, Intl, Date, Math, Map, Set },
    { filename: fullPath }
  )(moduleObj.exports, localRequire, moduleObj);
  return moduleObj.exports;
}

function renderBottomTabBar({
  pathname = "/",
  isAuthenticated = true,
  loading = false,
  user = { id: "u1", name: "Aarav" },
} = {}) {
  const Icons = loadComponentModule("components/ui/Icons.jsx");
  const LinkMock = ({ href, children, ...rest }) =>
    React.createElement("a", { href, ...rest }, children);

  const mod = loadComponentModule("components/BottomTabBar.jsx", {
    "next/link": { __esModule: true, default: LinkMock },
    "next/navigation": { usePathname: () => pathname },
    "@/context/AuthContext": {
      useAuth: () => ({ user, isAuthenticated, loading }),
    },
    "@/components/ui/Icons": Icons,
  });

  const BottomTabBar = mod.default;
  return renderToStaticMarkup(React.createElement(BottomTabBar));
}

describe("UI Parity & Redesign Acceptance Suite", () => {
  describe("R3 — Coach Tab & Coach Copy Absent", () => {
    it("renders BottomTabBar with 4 tabs (Today, Meals, Progress, Profile) and zero Coach references", () => {
      const html = renderBottomTabBar({ pathname: "/" });

      assert.match(html, /aria-label="Bottom Navigation"/);
      assert.match(html, /href="\/"[^>]*aria-current="page"[^>]*>.*Today/);
      assert.match(html, /href="\/meal-plan"[^>]*>.*Meals/);
      assert.match(html, /href="\/progress"[^>]*>.*Progress/);
      assert.match(html, /href="\/profile"[^>]*>.*Profile/);

      const linkCount = (html.match(/<a\b/g) || []).length;
      assert.equal(linkCount, 4, "BottomTabBar must render exactly 4 tab links");
      assert.doesNotMatch(html, /coach/i);
      assert.doesNotMatch(html, /\/coach/i);
    });

    it("highlights active Meals tab, supports profile avatar_url, and hides on hidden/unauth routes", () => {
      const mealsHtml = renderBottomTabBar({
        pathname: "/meal-plan",
        user: { id: "u1", name: "Aarav", avatar_url: "https://cdn.example.com/a.jpg" },
      });
      assert.match(mealsHtml, /href="\/meal-plan"[^>]*aria-current="page"/);
      assert.match(mealsHtml, /tabIconCapsuleActive/);
      assert.match(mealsHtml, /src="https:\/\/cdn\.example\.com\/a\.jpg"/);

      for (const hiddenRoute of [
        "/activity",
        "/scan",
        "/welcome",
        "/login",
        "/streak",
        "/privacy",
        "/delete-account",
      ]) {
        assert.equal(
          renderBottomTabBar({ pathname: hiddenRoute }),
          "",
          `BottomTabBar must hide on ${hiddenRoute}`
        );
      }

      assert.equal(renderBottomTabBar({ isAuthenticated: false }), "");
      assert.equal(renderBottomTabBar({ loading: true }), "");
    });

    it("BottomTabBar.module.css uses a symmetric 4-column grid without coach selectors", () => {
      const css = readSrc("components/BottomTabBar.module.css");
      assert.match(css, /grid-template-columns:\s*repeat\(4,\s*1fr\)/);
      assert.doesNotMatch(css, /repeat\(5,\s*1fr\)/);
      assert.doesNotMatch(css, /\.coachItem/);
      assert.doesNotMatch(css, /\.coachFloatingBtn/);
      assert.doesNotMatch(css, /\.coachFloatingBtnActive/);
    });

    it("FloatingScanButton.jsx does not reference BottomTabBar or Coach", () => {
      const src = readSrc("components/FloatingScanButton.jsx");
      assert.doesNotMatch(src, /BottomTabBar/i);
      assert.doesNotMatch(src, /\bcoach\b/i);
    });

    it("SubscriptionContext.jsx removes /coach from HARD_WALL_WORKSPACE_ROUTES while retaining /meal-plan and /activity", () => {
      const src = readSrc("context/SubscriptionContext.jsx");
      const match = src.match(
        /HARD_WALL_WORKSPACE_ROUTES\s*=\s*new Set\(\[([\s\S]*?)\]\)/
      );
      assert.ok(match, "HARD_WALL_WORKSPACE_ROUTES Set must be defined");
      const routesBlock = match[1];
      assert.doesNotMatch(routesBlock, /["']\/coach["']/);
      for (const requiredRoute of ["/", "/meal-plan", "/progress", "/scan", "/activity", "/streak"]) {
        assert.ok(
          routesBlock.includes(`"${requiredRoute}"`) ||
            routesBlock.includes(`'${requiredRoute}'`),
          `HARD_WALL_WORKSPACE_ROUTES must retain ${requiredRoute}`
        );
      }
    });

    it("scrubs Coach copy and Coach icons across welcome, ProUpgradeModal, profile, and MealDetailModal", () => {
      const filesToCheck = [
        "app/welcome/page.js",
        "components/ProUpgradeModal.jsx",
        "app/profile/page.js",
        "components/MealDetailModal.jsx",
      ];

      for (const rel of filesToCheck) {
        const src = readSrc(rel);
        for (const pattern of FORBIDDEN_COACH_PATTERNS) {
          assert.doesNotMatch(
            src,
            pattern,
            `${rel} must not contain Coach reference matching ${pattern}`
          );
        }
      }
    });
  });

  describe("R4 — Personalized Experience Copy Near Download Button", () => {
    it("renders Play Store download CTA on /welcome step 0 with personalized-experience copy and zero Coach/emoji content", () => {
      const Icons = loadComponentModule("components/ui/Icons.jsx");
      const ImageMock = (props) =>
        React.createElement("img", {
          src: props.src,
          alt: props.alt || "",
          width: props.width,
          height: props.height,
        });

      const welcomeMod = loadComponentModule("app/welcome/page.js", {
        "next/navigation": {
          useRouter: () => ({ push: () => {}, replace: () => {} }),
        },
        "next/image": { __esModule: true, default: ImageMock },
        "@/context/AuthContext": {
          useAuth: () => ({ isAuthenticated: false, loading: false }),
        },
        "@/components/InAppBrowserBanner": { __esModule: true, default: () => null },
        "@/components/RulerScale": { __esModule: true, default: () => null },
        "@/components/ui/Icons": Icons,
      });

      const html = renderToStaticMarkup(React.createElement(welcomeMod.default));
      const ctaMatch = html.match(
        /<a\b[^>]*href="https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.fitscan\.wellness"[^>]*>[\s\S]*?<\/a>/
      );
      assert.ok(ctaMatch, "/welcome step 0 must render Google Play download anchor");
      assert.match(ctaMatch[0], /for a more personalized experience/i);
      assert.doesNotMatch(html, /AI Health Coach|Health Coach|coaching/i);
      assert.equal(EMOJI_OR_DINGBAT_RE.test(html), false, "/welcome HTML must have zero raw emojis");
    });

    it("contains personalized-experience copy directly inside the Google Play download CTA in app/page.js and app/welcome/page.js", () => {
      for (const rel of ["app/page.js", "app/welcome/page.js"]) {
        const src = readSrc(rel);
        const directIdx = src.indexOf(
          "https://play.google.com/store/apps/details?id=com.fitscan.wellness"
        );
        const varIdx = src.lastIndexOf("PLAY_STORE_URL");
        const anchorIdx = varIdx !== -1 ? varIdx : directIdx;
        const ctaSection = anchorIdx !== -1 ? src.slice(anchorIdx, anchorIdx + 800) : "";
        assert.ok(
          src.includes("com.fitscan.wellness"),
          `${rel} must link to Google Play com.fitscan.wellness`
        );
        assert.match(
          ctaSection,
          /for a more personalized experience/i,
          `${rel} must display 'for a more personalized experience' near/inside the download CTA`
        );
      }
    });
  });

  describe("R2 — Android UI Parity & Route Integrity", () => {
    it("validates /activity route, Suspense wrapping, CalendarGrid/PortionEditModal parity, and Warm Botanical Linen CSS", () => {
      const activitySrc = readSrc("app/activity/page.js");
      const activityCss = readSrc("app/activity/page.module.css");

      assert.match(activitySrc, /<Suspense\b/);
      assert.match(activitySrc, /useSearchParams\(/);
      assert.match(activitySrc, /<ScreenHeader[^>]*title="My activity"[^>]*backHref="\/"/);
      assert.match(activitySrc, /router\.replace\(["']\/welcome["']\)/);
      assert.match(activitySrc, /PERIOD_ORDER\s*=\s*\["day",\s*"week",\s*"month"\]/);
      assert.match(activitySrc, /\\d\{4\}-\\d\{2\}-\\d\{2\}/);
      assert.match(activitySrc, /!hasAccess\s*\?/);
      assert.match(activitySrc, /openUpgradeModal\(/);
      assert.match(activitySrc, /<CalendarGrid\b/);
      for (const prop of [
        "year={",
        "month={",
        "calendarData={",
        "selectedDate={",
        "onSelectDate={",
        "onChangeMonth={",
      ]) {
        assert.ok(activitySrc.includes(prop), `/activity must pass ${prop} to CalendarGrid`);
      }
      assert.match(activitySrc, /<PortionEditModal\b/);
      assert.match(activitySrc, /<dialog\b/);

      // Render ActivityPage shell via SSR to confirm Suspense boundary works cleanly without bailout errors
      const Icons = loadComponentModule("components/ui/Icons.jsx");
      const Stub = () => null;
      const activityMod = loadComponentModule("app/activity/page.js", {
        "next/link": {
          __esModule: true,
          default: ({ href, children, ...rest }) =>
            React.createElement("a", { href, ...rest }, children),
        },
        "next/navigation": {
          useRouter: () => ({ push: () => {}, replace: () => {} }),
          useSearchParams: () => new URLSearchParams(""),
        },
        "@/context/AuthContext": {
          useAuth: () => ({ isAuthenticated: true, loading: false }),
        },
        "@/context/ToastContext": {
          useToast: () => ({ showToast: () => {} }),
        },
        "@/hooks/useSubscription": {
          useSubscription: () => ({
            hasAccess: true,
            requireAccess: () => true,
            handleApiError: () => false,
            openUpgradeModal: () => {},
          }),
        },
        "@/components/ui": {
          ScreenHeader: ({ title, backHref }) =>
            React.createElement("header", null, React.createElement("a", { href: backHref }, title)),
        },
        "@/components/InAppBrowserBanner": { __esModule: true, default: () => null },
        "@/components/RulerScale": { __esModule: true, default: () => null },
        "@/components/ui/Icons": Icons,
        "@/components/CalendarGrid": { __esModule: true, default: Stub },
        "@/components/PortionEditModal": { __esModule: true, default: Stub },
        "@/lib/api": {
          getCalendarMonth: async () => ({}),
          getDailySummary: async () => ({}),
          updateFoodItemPortion: async () => ({}),
        },
      });
      const activityHtml = renderToStaticMarkup(React.createElement(activityMod.default));
      assert.match(activityHtml, /My activity/);
      assert.match(activityHtml, /href="\/"/);

      // Warm Botanical Linen tokens & zero legacy neon hexes
      assert.match(activityCss, /var\(--color-bg\)/);
      assert.match(activityCss, /var\(--color-surface\)/);
      assert.match(activityCss, /var\(--color-primary\)/);
      for (const legacyHex of ["#00D287", "#f85149", "#60A5FA", "#34D399"]) {
        const re = new RegExp(legacyHex, "i");
        assert.doesNotMatch(activitySrc, re, `activity/page.js must not use ${legacyHex}`);
        assert.doesNotMatch(activityCss, re, `activity/page.module.css must not use ${legacyHex}`);
      }
    });

    it("validates /meal-plan Warm Botanical Linen redesign, zero legacy hexes/dingbats, no duplicate paywall, and @media print", () => {
      const mealPlanSrc = readSrc("app/meal-plan/page.js");
      const mealPlanCss = readSrc("app/meal-plan/page.module.css");

      assert.match(mealPlanSrc, /<ScreenHeader\b/);
      assert.match(mealPlanSrc, /title="Meal Plan Details"/);
      assert.match(mealPlanSrc, /<MealDetailModal\b/);
      assert.match(mealPlanSrc, /router\.replace\(["']\/welcome["']\)/);
      assert.match(mealPlanSrc, /Tap to Retry/);
      assert.match(mealPlanSrc, /loadError/);
      assert.match(mealPlanSrc, /formatLocalDateKey/);
      assert.doesNotMatch(mealPlanSrc, /toISOString\(\)\.split\(["']T["']\)\[0\]/);
      assert.doesNotMatch(mealPlanSrc, /ProUpgradeModal/);

      for (const dingbat of ["⠿", "⇄", "⇣", "▾", "▴"]) {
        assert.equal(
          mealPlanSrc.includes(dingbat),
          false,
          `meal-plan/page.js must not contain Unicode dingbat ${dingbat}`
        );
      }

      for (const legacyHex of [
        "#0b1120",
        "#0f172a",
        "#1e1b4b",
        "#6366f1",
        "#a5b4fc",
        "#34d399",
        "#fbbf24",
      ]) {
        const re = new RegExp(legacyHex, "i");
        assert.doesNotMatch(mealPlanSrc, re, `meal-plan/page.js must not use ${legacyHex}`);
        assert.doesNotMatch(mealPlanCss, re, `meal-plan/page.module.css must not use ${legacyHex}`);
      }

      assert.match(mealPlanCss, /@media\s+print\s*\{/);
      assert.match(mealPlanCss, /var\(--color-bg\)/);
      assert.match(mealPlanCss, /var\(--color-surface\)/);
    });

    it("validates / Suspense + ?date= drilldown + Back to Today and clean DateStrip.module.css", () => {
      const homeSrc = readSrc("app/page.js");
      const dateStripCss = readSrc("components/DateStrip.module.css");

      assert.match(homeSrc, /<Suspense\b/);
      assert.match(homeSrc, /useSearchParams\(/);
      assert.match(homeSrc, /parseValidDateParam/);
      assert.match(homeSrc, /lastLoadedDateRef/);
      assert.match(homeSrc, /Back to Today/);
      assert.match(homeSrc, /href="\/"/);
      assert.match(homeSrc, /isToday\s*&&\s*activePlan/);
      assert.match(homeSrc, /\{isToday\s*&&\s*morningBriefing[\s\S]*?<MorningBriefingCard/);
      assert.match(homeSrc, /\{isToday\s*\?\s*\(\s*<MissedMealBanner/s);

      assert.doesNotMatch(dateStripCss, /rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0\.05\s*\)/);
      assert.doesNotMatch(dateStripCss, /rgba\(\s*232\s*,\s*160\s*,\s*32\s*,\s*0\.4\s*\)/);
    });

    it("enforces zero raw emojis across all touched frontend pages and components", () => {
      const touchedFiles = [
        "components/BottomTabBar.jsx",
        "components/FloatingScanButton.jsx",
        "context/SubscriptionContext.jsx",
        "components/ProUpgradeModal.jsx",
        "components/MealDetailModal.jsx",
        "app/welcome/page.js",
        "app/profile/page.js",
        "app/page.js",
        "app/meal-plan/page.js",
        "app/activity/page.js",
      ];

      for (const rel of touchedFiles) {
        const src = readSrc(rel);
        assert.equal(
          EMOJI_OR_DINGBAT_RE.test(src),
          false,
          `${rel} must contain zero raw emojis or dingbats`
        );
      }
    });
  });
});
