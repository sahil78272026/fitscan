"use client";

import { useEffect } from "react";
import Image from "next/image";

export default function GlobalError({ error, reset }) {
  useEffect(() => {
    console.error("Top-level web application error:", error);
  }, [error]);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        padding: "2rem",
        backgroundColor: "#FAF7F2",
        color: "#1A241A",
        textAlign: "center",
        fontFamily: "var(--font-sans, 'Instrument Sans', -apple-system, sans-serif)",
      }}
    >
      <Image
        src="/corecontrol_logo.png"
        alt="CoreControl"
        width={64}
        height={64}
        priority
        style={{
          borderRadius: "16px",
          boxShadow: "0 6px 16px rgba(26, 36, 26, 0.10)",
          marginBottom: "1.5rem",
        }}
      />
      <h1
        style={{
          fontFamily: "var(--font-display, 'Fraunces', Georgia, serif)",
          fontSize: "1.5rem",
          fontWeight: "700",
          marginBottom: "0.5rem",
          color: "#1A241A",
        }}
      >
        Something went wrong
      </h1>
      <p
        style={{
          fontSize: "0.95rem",
          color: "#667766",
          maxWidth: "420px",
          marginBottom: "1.5rem",
          lineHeight: "1.5",
        }}
      >
        An unexpected error occurred while loading this view. You can retry to reload the page state.
      </p>
      <button
        type="button"
        onClick={() => reset()}
        style={{
          backgroundColor: "#2E6B34",
          color: "#FFFFFF",
          fontWeight: "600",
          fontSize: "0.95rem",
          padding: "0.75rem 1.75rem",
          borderRadius: "10px",
          border: "none",
          cursor: "pointer",
          boxShadow: "0 3px 8px rgba(46, 107, 52, 0.20)",
          transition: "background-color 0.2s ease",
        }}
      >
        Retry
      </button>
    </div>
  );
}
