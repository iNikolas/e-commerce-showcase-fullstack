"use client";

import { useEffect } from "react";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalRouteError({ error, reset }: ErrorPageProps) {
  const isChunkError =
    error.name === "ChunkLoadError" ||
    /loading chunk|chunkloaderror/i.test(error.message);

  useEffect(() => {
    console.error("Unhandled route error:", error);
  }, [error]);

  return (
    <div className="mx-auto max-w-lg py-16 px-4">
      <div className="rounded-box border border-error/30 bg-base-200 p-6 space-y-4">
        <h2 className="text-lg font-semibold">
          {isChunkError
            ? "A new version of the app was deployed"
            : "Something went wrong"}
        </h2>
        <p className="text-sm opacity-80">
          {isChunkError
            ? "Reload the page to fetch the latest application files."
            : error.message || "A temporary error occurred. Please try again."}
        </p>
        <div className="flex gap-2">
          {!isChunkError && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={reset}
            >
              Try again
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
        </div>
      </div>
    </div>
  );
}
