"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

export default function UndefinedRouteFallback() {
  const params = useParams();
  const router = useRouter();

  useEffect(() => {
    const slug = params?.slug;
    const target = Array.isArray(slug)
      ? `/${slug.join("/")}`
      : slug
        ? `/${slug}`
        : "/dashboard";
    router.replace(target);
  }, [params, router]);

  return (
    <div
      className={"admin-static-f6c3b7ea48 flex items-center justify-center"}

    >
      <p className="text-secondary text-md">Redirecting to page...</p>
    </div>
  );
}
