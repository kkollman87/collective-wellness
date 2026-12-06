"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  consumeInitialNativeDeepLink,
  flushNativeSessionCookies,
  installNativeBridgeRuntime,
} from "./bridge";

function getCurrentLocationPath(fallbackPathname: string): string {
  if (typeof window === "undefined") return fallbackPathname;
  return `${window.location.pathname || fallbackPathname}${window.location.search}${window.location.hash}`;
}

export default function NativeBridgeProvider() {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef<string>(pathname || "/");

  useEffect(() => {
    pathnameRef.current = pathname || "/";
  }, [pathname]);

  useEffect(() => {
    const teardown = installNativeBridgeRuntime({
      getCurrentPath: () => pathnameRef.current,
      onNavigate: (targetPath) => {
        if (targetPath !== getCurrentLocationPath(pathnameRef.current)) {
          router.push(targetPath);
        }
      },
      onBack: () => {
        router.back();
      },
    });

    const initialDeepLink = consumeInitialNativeDeepLink();
    if (initialDeepLink && initialDeepLink !== getCurrentLocationPath(pathnameRef.current)) {
      router.replace(initialDeepLink);
    }

    const handleVisibilityOrHide = () => {
      if (document.visibilityState === "hidden") {
        flushNativeSessionCookies();
      }
    };
    const handlePageHide = () => {
      flushNativeSessionCookies();
    };

    document.addEventListener("visibilitychange", handleVisibilityOrHide);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityOrHide);
      window.removeEventListener("pagehide", handlePageHide);
      teardown();
    };
  }, [router]);

  return null;
}
