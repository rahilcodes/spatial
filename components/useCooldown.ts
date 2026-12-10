"use client";

import { useCallback, useEffect, useState } from "react";

/** Seconds-left countdown for "resend" buttons. Returns [secondsLeft, start(seconds)]. */
export function useCooldown(): [number, (seconds: number) => void] {
  const [until, setUntil] = useState(0);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (!until) return;
    const tick = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [until]);

  const start = useCallback((seconds: number) => setUntil(Date.now() + Math.max(0, seconds) * 1000), []);
  return [left, start];
}

/** Shown under "we sent a code": the two things that most often stop a code being found. */
export const OTP_HINT =
  "It can take a minute to arrive — check your spam or promotions folder too. The code works for 10 minutes.";
