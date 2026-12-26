import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Mail, Lock, ArrowRight, Sparkles } from "lucide-react";
import heroImage from "@/assets/property-2.jpg";
import {
  getBrowserAccount,
  isAppwriteBrowserConfigured,
  ID,
  OAuthProvider,
} from "@/integrations/appwrite/browser";
import { establishSession } from "@/lib/auth";
import {
  describeAuthError,
  getAuthErrorMessage,
  getOAuthProviderStatus,
  validateLoginFields,
} from "@/lib/login-helpers";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Sign in — Makaan Mitra" }] }),
  component: Login,
});

function Login() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Synchronous lock: React state updates are async, so rapid double-clicks
  // would otherwise pass `if (submitting)` before the re-render and fire twice.
  const submittingRef = useRef(false);
  const navigate = useNavigate();

  const isConfigured = isAppwriteBrowserConfigured();
  const oauth = getOAuthProviderStatus();

  // Reuse an existing active Appwrite session (including OAuth callbacks)
  // without creating another session; bridge it to the HttpOnly cookie.
  useEffect(() => {
    if (!isConfigured) return;
    let active = true;
    (async () => {
      try {
        const account = getBrowserAccount();
        const session = await account.getSession("current");
        const user = await account.get();
        if (!active) return;
        await establishSession(user.$id, session.$id);
        navigate({ to: "/dashboard" });
      } catch {
        // No active session — stay on the login form.
      }
    })();
    return () => {
      active = false;
    };
  }, [isConfigured, navigate]);

  const handleOAuth = async (provider: "google" | "apple") => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setError(null);
    setSubmitting(true);
    try {
      await getBrowserAccount().createOAuth2Session({
        provider:
          provider === "google" ? OAuthProvider.Google : OAuthProvider.Apple,
        success: `${window.location.origin}/login`,
        failure: `${window.location.origin}/login`,
      });
    } catch (err) {
      console.warn(
        "[Appwrite Auth]",
        describeAuthError("account.createOAuth2Session", err),
      );
      setError(getAuthErrorMessage(err));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setError(null);
    setInfo(null);
    const validationError = validateLoginFields(
      mode,
      email,
      password,
      fullName,
    );
    if (validationError) {
      setError(validationError);
      return;
    }
    if (!isConfigured) {
      setError(
        "Appwrite is not configured. Set VITE_APPWRITE_ENDPOINT, VITE_APPWRITE_PROJECT_ID and VITE_APPWRITE_DATABASE_ID.",
      );
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    let endpoint:
      | "account.getSession"
      | "account.get"
      | "account.create"
      | "account.createEmailPasswordSession"
      | "establishSession" = "account.getSession";
    try {
      const account = getBrowserAccount();

      // Never create a new session while one is already active.
      const existingSession = await account
        .getSession("current")
        .catch(() => null);
      if (existingSession) {
        endpoint = "account.get";
        const existingUser = await account.get();
        endpoint = "establishSession";
        await establishSession(existingUser.$id, existingSession.$id);
        navigate({ to: "/dashboard" });
        return;
      }

      let sessionId: string;
      let userId: string;
      if (mode === "signin") {
        endpoint = "account.createEmailPasswordSession";
        const session = await account.createEmailPasswordSession({
          email,
          password,
        });
        sessionId = session.$id;
        endpoint = "account.get";
        userId = (await account.get()).$id;
      } else {
        endpoint = "account.create";
        const user = await account.create({
          userId: ID.unique(),
          email,
          password,
          name: fullName || undefined,
        });
        endpoint = "account.createEmailPasswordSession";
        const session = await account.createEmailPasswordSession({
          email,
          password,
        });
        sessionId = session.$id;
        userId = user.$id;
      }
      endpoint = "establishSession";
      await establishSession(userId, sessionId);
      navigate({ to: "/dashboard" });
    } catch (err) {
      console.warn("[Appwrite Auth]", describeAuthError(endpoint, err));
      setError(getAuthErrorMessage(err));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-[calc(100vh-80px)] lg:grid-cols-2">
      <div className="relative hidden overflow-hidden lg:block">
        <img src={heroImage} alt="" className="size-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-tr from-background via-background/40 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-12">
          <div className="inline-flex items-center gap-2 rounded-full border border-gold/40 bg-background/40 px-4 py-1.5 text-xs uppercase tracking-[0.2em] text-gold backdrop-blur">
            <Sparkles className="h-3 w-3" /> Members get early access
          </div>
          <h2 className="mt-6 font-serif text-5xl text-balance">
            Where India's finest homes find their people.
          </h2>
        </div>
      </div>

      <div className="flex items-center justify-center px-6 py-16">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md"
        >
          <Link
            to="/"
            className="text-xs uppercase tracking-[0.25em] text-gold"
          >
            Makaan Mitra NextGen
          </Link>
          <h1 className="mt-4 font-serif text-5xl">
            {mode === "signin" ? "Welcome back." : "Create your account."}
          </h1>
          <p className="mt-2 text-muted-foreground">
            {mode === "signin"
              ? "Sign in to your concierge dashboard."
              : "Begin your journey to a better address."}
          </p>

          <form className="mt-10 space-y-4" onSubmit={handleSubmit}>
            {mode === "signup" && (
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-md border border-border bg-card px-4 py-3 text-sm"
                placeholder="Full name"
              />
            )}
            <div className="relative">
              <Mail className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-md border border-border bg-card px-4 py-3 pl-10 text-sm"
                placeholder="you@example.com"
              />
            </div>
            <div className="relative">
              <Lock className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-md border border-border bg-card px-4 py-3 pl-10 text-sm"
                placeholder="Password"
              />
            </div>
            {error && (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {error}
              </p>
            )}
            {info && <p className="text-sm text-gold">{info}</p>}
            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-gold py-3 text-sm font-medium text-gold-foreground shadow-gold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting
                ? mode === "signin"
                  ? "Signing in..."
                  : "Creating account..."
                : mode === "signin"
                  ? "Sign in"
                  : "Create account"}{" "}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
            <div className="h-px flex-1 bg-border" /> or continue with{" "}
            <div className="h-px flex-1 bg-border" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={!oauth.google || submitting}
              title={
                oauth.google ? "Continue with Google" : oauth.missingConfig
              }
              onClick={() => void handleOAuth("google")}
              className="rounded-md border border-border bg-card py-3 text-sm hover:bg-accent/40 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Google
            </button>
            <button
              type="button"
              disabled={!oauth.apple || submitting}
              title={oauth.apple ? "Continue with Apple" : oauth.missingConfig}
              onClick={() => void handleOAuth("apple")}
              className="rounded-md border border-border bg-card py-3 text-sm hover:bg-accent/40 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Apple
            </button>
          </div>
          {!oauth.google && !oauth.apple && (
            <p className="mt-3 text-xs text-muted-foreground">
              Google and Apple sign-in are disabled: {oauth.missingConfig}
            </p>
          )}

          <p className="mt-8 text-center text-sm text-muted-foreground">
            {mode === "signin" ? "New here?" : "Already have an account?"}{" "}
            <button
              onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
              className="text-gold hover:underline"
            >
              {mode === "signin" ? "Create account" : "Sign in"}
            </button>
          </p>
        </motion.div>
      </div>
    </div>
  );
}
