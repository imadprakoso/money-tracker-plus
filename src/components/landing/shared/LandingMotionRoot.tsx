"use client";

import React from "react";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";

export function LandingMotionRoot({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
