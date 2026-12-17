"use client";

import React, { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function DisputesRedirectContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const contextParam = searchParams.get("context");

  useEffect(() => {
    const params = new URLSearchParams();
    if (contextParam) params.set("context", contextParam);
    params.set("tab", "disputes");
    router.replace(`/support?${params.toString()}`);
  }, [contextParam, router]);

  return (
    <main className="admin-page">
      <div className="text-muted text-body-lg p-6">
        Redirecting to Support &amp; Disputes...
      </div>
    </main>
  );
}

export default function DisputesPage() {
  return (
    <Suspense
      fallback={
        <main className="admin-page">
          <div className="text-muted text-body-lg p-6">
            Loading Support &amp; Disputes...
          </div>
        </main>
      }
    >
      <DisputesRedirectContent />
    </Suspense>
  );
}
