"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { core } from "@/lib/mood/rules";
import { credentialProblem, normalizeUsername, PASSWORD_MAX, PASSWORD_MIN, RepoError } from "@/lib/repo/types";
import { useApp } from "../AppProvider";
import { Button, Logo } from "../ui";

/** Design-review pages stay open without an account. */
const OPEN_PATHS = [/^\/lab(\/|$)/];

/**
 * Every page needs a study account (ID + password): each person's Archive, Drops and pickups belong to their own
 * account. Shown in place of the page — the URL is kept, so a shared Drop link opens right after signing in.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const { account, status } = useApp();
  const pathname = usePathname() ?? "/";
  if (OPEN_PATHS.some((re) => re.test(pathname))) return <>{children}</>;
  if (status.kind === "error") return <>{children}</>; // the page explains the configuration problem
  if (account === undefined) return <AuthBackdrop><div className="auth-splash" role="status" aria-label="Loading Soundscape"><Logo /></div></AuthBackdrop>;
  if (account === null) return <LoginScreen />;
  return <>{children}</>;
}

/** Quiet mood-palette gradient behind the sign-in card (colour cores of the mood kit, depth 2). */
function AuthBackdrop({ children }: { children: ReactNode }) {
  const style = {
    ["--g1" as string]: core("calm", 2),
    ["--g2" as string]: core("romantic", 2),
    ["--g3" as string]: core("happy", 2),
    ["--g4" as string]: core("sad", 2),
  };
  return (
    <main className="auth-screen" style={style}>
      <div className="auth-glow" aria-hidden />
      {children}
    </main>
  );
}

type Mode = "signin" | "signup";

function LoginScreen() {
  const { signIn, signUp, mode: appMode } = useApp();
  const invited = /^\/invite\//.test(usePathname() ?? "");
  const [mode, setMode] = useState<Mode>(invited ? "signup" : "signin");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const idRef = useRef<HTMLInputElement>(null);
  const uid = useId();

  useEffect(() => {
    setError(null);
    setTouched(false);
    setConfirm("");
    idRef.current?.focus();
  }, [mode]);

  const u = normalizeUsername(username);
  const problem = mode === "signup" ? credentialProblem(u, password, confirm) : !u || !password ? "Enter your ID and password." : null;
  const mismatch = mode === "signup" && confirm.length > 0 && confirm !== password;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (busy || problem) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === "signup") await signUp(u, password);
      else await signIn(u, password);
    } catch (err) {
      setError(err instanceof RepoError ? err.message : "Something went wrong. Check your connection and try again.");
      setBusy(false);
    }
  };

  return (
    <AuthBackdrop>
      <div className="auth-column">
        <header className="auth-brand">
          <div className="auth-logo"><Logo /></div>
          <p className="auth-tagline">Songs, places and feelings —<br />your own musical archive.</p>
        </header>

        {invited && (
          <p className="auth-invite" role="note">
            <b>A friend invited you.</b> Create an account and save your first memory — you both get 2 bonus song recognitions.
          </p>
        )}
        <section className="auth-card" aria-labelledby={`${uid}-h`}>
          <div className="auth-tabs" role="tablist" aria-label="Account">
            {(["signin", "signup"] as Mode[]).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} className="auth-tab" onClick={() => setMode(m)}>
                {m === "signin" ? "Sign in" : "Create account"}
              </button>
            ))}
          </div>
          <h1 id={`${uid}-h`} className="sr-only">{mode === "signin" ? "Sign in to Soundscape" : "Create a Soundscape account"}</h1>

          <form className="grid gap-3.5" onSubmit={submit} noValidate>
            <label className="auth-field">
              <span>ID</span>
              <input ref={idRef} className="input" name="username" value={username} onChange={(e) => setUsername(e.target.value)}
                autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" maxLength={20}
                placeholder="e.g. jalen.k" aria-describedby={mode === "signup" ? `${uid}-idhint` : undefined} />
              {mode === "signup" && <small id={`${uid}-idhint`} className="meta">3–20 characters · lowercase letters, numbers, . _ -</small>}
            </label>

            <div className="auth-field">
              <label htmlFor={`${uid}-pw`}>Password</label>
              <span className="relative block">
                <input id={`${uid}-pw`} className="input pr-16" name="password" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"} maxLength={PASSWORD_MAX}
                  placeholder={mode === "signup" ? `At least ${PASSWORD_MIN} characters` : ""} />
                <button type="button" className="auth-show" onClick={() => setShow((v) => !v)} aria-pressed={show} aria-label={show ? "Hide password" : "Show password"}>
                  {show ? "Hide" : "Show"}
                </button>
              </span>
            </div>

            {mode === "signup" && (
              <label className="auth-field">
                <span>Confirm password</span>
                <input className="input" name="confirm" type={show ? "text" : "password"} value={confirm} onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password" maxLength={PASSWORD_MAX} aria-invalid={mismatch || undefined} />
                {mismatch && <small className="text-danger text-[12.5px]">The two passwords don&apos;t match.</small>}
              </label>
            )}

            {(error || (touched && problem)) && (
              <p role="alert" className="auth-error">{error ?? problem}</p>
            )}

            <Button type="submit" block disabled={busy} aria-busy={busy}>
              {busy ? (mode === "signup" ? "Creating your account…" : "Signing in…") : mode === "signup" ? "Create account" : "Sign in"}
            </Button>
          </form>

          <p className="auth-foot">
            {mode === "signup"
              ? "Your Archive is private to this account. There's no password reset in this study — keep your ID and password somewhere safe."
              : "New here? Create an account with just an ID and a password."}
          </p>
        </section>

        <p className="auth-note">
          {appMode === "demo"
            ? "Preview: accounts and memories are stored only in this browser."
            : "Only what you choose to share appears on the public map. Everything else stays in your own Archive."}
        </p>
      </div>
    </AuthBackdrop>
  );
}
