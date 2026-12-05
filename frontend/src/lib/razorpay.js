/**
 * Dynamic script loader for Razorpay Checkout (https://checkout.razorpay.com/v1/checkout.js).
 * Safe for Next.js SSR hydration and ensures idempotency without hanging on stale/failed scripts.
 */
const RAZORPAY_SCRIPT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

let inFlightLoadPromise = null;
let inFlightScript = null;

function getScriptStatus(script) {
  if (!script) return null;
  return (
    script.dataset?.razorpayStatus ||
    (typeof script.getAttribute === "function" ? script.getAttribute("data-razorpay-status") : null)
  );
}

function setScriptStatus(script, status) {
  if (!script) return;
  if (script.dataset) {
    script.dataset.razorpayStatus = status;
  }
  if (typeof script.setAttribute === "function") {
    script.setAttribute("data-razorpay-status", status);
  }
}

function removeScriptElement(script) {
  if (!script) return;
  if (typeof script.remove === "function") {
    script.remove();
  } else if (script.parentNode && typeof script.parentNode.removeChild === "function") {
    script.parentNode.removeChild(script);
  }
}

function attachScriptListeners(script, isNew = false) {
  inFlightScript = script;
  inFlightLoadPromise = new Promise((resolve) => {
    let settled = false;

    const cleanup = () => {
      if (typeof script.removeEventListener === "function") {
        script.removeEventListener("load", handleLoad);
        script.removeEventListener("error", handleError);
      }
      if (script.onload === handleLoad) script.onload = null;
      if (script.onerror === handleError) script.onerror = null;
    };

    const finish = (loaded) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (inFlightScript === script) {
        inFlightScript = null;
        inFlightLoadPromise = null;
      }
      resolve(loaded);
    };

    const handleLoad = () => {
      setScriptStatus(script, "loaded");
      finish(true);
    };

    const handleError = () => {
      setScriptStatus(script, "error");
      removeScriptElement(script);
      finish(false);
    };

    if (typeof script.addEventListener === "function") {
      script.addEventListener("load", handleLoad, { once: true });
      script.addEventListener("error", handleError, { once: true });
    }
    if (isNew || typeof script.addEventListener !== "function") {
      if (!script.onload) script.onload = handleLoad;
      if (!script.onerror) script.onerror = handleError;
    }
  });

  return inFlightLoadPromise;
}

export function loadRazorpayScript() {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(false);
  }
  if (window.Razorpay) {
    return Promise.resolve(true);
  }

  const existingScript =
    typeof document.querySelector === "function"
      ? document.querySelector(`script[src="${RAZORPAY_SCRIPT_SRC}"]`)
      : null;

  if (
    inFlightLoadPromise &&
    inFlightScript &&
    (!existingScript || existingScript === inFlightScript)
  ) {
    return inFlightLoadPromise;
  }

  if (existingScript) {
    const status = getScriptStatus(existingScript);
    const readyState = existingScript.readyState;

    if (status === "error") {
      // Remove failed script element so a fresh retry can proceed cleanly.
      removeScriptElement(existingScript);
    } else if (status === "loaded" || readyState === "complete" || readyState === "loaded") {
      // Script completed earlier without populating window.Razorpay; remove stale element and fail fast.
      removeScriptElement(existingScript);
      return Promise.resolve(false);
    } else {
      return attachScriptListeners(existingScript, false);
    }
  }

  const target = document.body || document.head;
  if (!target || typeof document.createElement !== "function") {
    return Promise.resolve(false);
  }

  const script = document.createElement("script");
  script.src = RAZORPAY_SCRIPT_SRC;
  script.async = true;
  setScriptStatus(script, "loading");

  const promise = attachScriptListeners(script, true);
  target.appendChild(script);
  return promise;
}
