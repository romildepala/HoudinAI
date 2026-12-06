import { useEffect } from "react";
import { useLocation, useParams } from "wouter";
import { apiRequest } from "@/lib/queryClient";

/**
 * /s/<token>: the performer's private show link. Links this phone to the
 * performer (remote answers on), then shows the normal app. The token is
 * removed from the address bar straight away.
 */
export default function ShowLink() {
  const params = useParams<{ token: string }>();
  const [, setLocation] = useLocation();

  useEffect(() => {
    const token = params.token;
    window.history.replaceState(null, "", "/");
    apiRequest("POST", "/api/remote/link", { token })
      .catch(() => undefined)
      .finally(() => setLocation("/", { replace: true }));
  }, []);

  return <div className="min-h-dvh bg-lk-bg" />;
}
