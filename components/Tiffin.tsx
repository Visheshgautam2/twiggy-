"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

/** The steel lunch carrier: a lid, then one tier per child, held by a clasp when closed. */
export function Tiffin({ children, closed = false }: { children: ReactNode; closed?: boolean }) {
  return (
    <div className={`tiffin ${closed ? "closed" : ""}`}>
      <div className="tiffin-handle" aria-hidden="true" />
      <div className="tiffin-lid" aria-hidden="true" />
      <div className="tiffin-tiers">
        <AnimatePresence initial={false} mode="popLayout">{children}</AnimatePresence>
      </div>
      <div className="tiffin-foot" aria-hidden="true" />
    </div>
  );
}

export function Tier({ children, className = "", ...rest }: { children: ReactNode; className?: string; onClick?: () => void }) {
  const still = useReducedMotion();
  return (
    <motion.div
      layout={!still}
      className={`tier ${className}`}
      initial={still ? false : { y: -36, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={still ? { opacity: 0 } : { x: 60, opacity: 0 }}
      transition={{ type: "spring", stiffness: 420, damping: 30 }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}
