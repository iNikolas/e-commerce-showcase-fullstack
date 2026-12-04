"use client";

import { Clock } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface ExpirationCountdownProps {
  expiresAt: string;
  onElapsed?: () => void;
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1_000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function ExpirationCountdown({
  expiresAt,
  onElapsed,
}: ExpirationCountdownProps) {
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const elapsedTriggeredRef = useRef(false);

  useEffect(() => {
    elapsedTriggeredRef.current = false;
    const targetTime = new Date(expiresAt).getTime();

    const update = () => {
      const diff = targetTime - Date.now();
      setRemainingMs(Math.max(0, diff));

      if (diff <= 0 && !elapsedTriggeredRef.current) {
        elapsedTriggeredRef.current = true;
        onElapsed?.();
      }
    };

    update();
    const intervalId = setInterval(update, 1_000);
    return () => clearInterval(intervalId);
  }, [expiresAt, onElapsed]);

  if (remainingMs === null) {
    return (
      <div className="badge badge-outline gap-1.5 font-mono text-xs py-3">
        <Clock className="size-3.5" />
        --:--
      </div>
    );
  }

  const isExpired = remainingMs <= 0;
  const isUrgent = remainingMs > 0 && remainingMs <= 60_000;

  return (
    <div
      className={`badge gap-1.5 font-mono text-xs py-3 px-3 ${
        isExpired
          ? "badge-error badge-soft"
          : isUrgent
            ? "badge-warning badge-soft"
            : "badge-outline"
      }`}
    >
      <Clock className="size-3.5" />
      {isExpired ? (
        <span>Window elapsed — awaiting expiration worker…</span>
      ) : (
        <span>Expires in {formatDuration(remainingMs)}</span>
      )}
    </div>
  );
}
