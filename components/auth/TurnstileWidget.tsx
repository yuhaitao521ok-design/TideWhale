"use client";

import { useEffect, useRef, useState } from "react";

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: "auto" | "light" | "dark";
      action?: string;
      callback: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    },
  ) => string;
  remove: (widgetId: string) => void;
}

/**
 * Cloudflare Turnstile widget. Renders nothing when the deployment has no site
 * key (then the API also skips verification), so auth pages stay usable.
 */
export default function TurnstileWidget({
  onToken,
  action,
}: {
  onToken: (token: string) => void;
  action?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [siteKey, setSiteKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/config", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const key = (data as { turnstileSiteKey?: unknown }).turnstileSiteKey;
        setSiteKey(typeof key === "string" && key ? key : null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!siteKey) return;
    let widgetId: string | null = null;
    let disposed = false;

    function render() {
      if (disposed || !containerRef.current) return;
      const api = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
      if (!api) return;
      widgetId = api.render(containerRef.current, {
        sitekey: siteKey as string,
        theme: "auto",
        action,
        callback: (token) => onToken(token),
        "expired-callback": () => onToken(""),
        "error-callback": () => onToken(""),
      });
    }

    if ((window as unknown as { turnstile?: TurnstileApi }).turnstile) {
      render();
    } else {
      const script = document.createElement("script");
      script.src = SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      script.onload = render;
      document.head.appendChild(script);
    }

    return () => {
      disposed = true;
      const api = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
      if (api && widgetId) api.remove(widgetId);
    };
  }, [action, onToken, siteKey]);

  if (!siteKey) return null;
  return <div ref={containerRef} className="min-h-[65px]" aria-label="turnstile" />;
}
