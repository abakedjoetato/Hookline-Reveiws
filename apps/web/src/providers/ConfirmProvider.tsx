"use client";

import * as React from "react";
import { Dialog } from "@platform/ui";
import { AlertTriangle, Loader2 } from "lucide-react";

export interface ConfirmOptions {
  title: string;
  /** One or two plain sentences about what happens */
  body?: React.ReactNode;
  /** The button's words, naming the act ("End broadcast"), never "OK" */
  confirmLabel: string;
  cancelLabel?: string;
  /** Red button for acts that remove or end something */
  danger?: boolean;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = React.createContext<ConfirmFn | null>(null);

/**
 * Themed confirms in place of the browser's own pop-up: they match the site,
 * work with the keyboard (Enter confirms, Escape cancels, Tab stays inside)
 * and don't get blocked or look like a scam inside TikTok's in-app browser.
 *
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title: "End your broadcast?", confirmLabel: "End broadcast", danger: true }))) return;
 */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const [busy, setBusy] = React.useState(false);

  const confirm = React.useCallback<ConfirmFn>(
    (options) =>
      new Promise<boolean>((resolve) => {
        setBusy(false);
        setState((prev) => {
          prev?.resolve(false);
          return { ...options, resolve };
        });
      }),
    [],
  );

  const close = (ok: boolean) => {
    if (!state) return;
    if (ok) setBusy(true);
    state.resolve(ok);
    setState(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Dialog isOpen={Boolean(state)} onClose={() => close(false)} title={state?.title ?? ""} className="max-w-md">
        {state && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              close(true);
            }}
            className="space-y-5"
          >
            {state.body && (
              <div className="flex gap-3 text-sm leading-relaxed text-zinc-300">
                {state.danger && <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" aria-hidden />}
                <div>{state.body}</div>
              </div>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => close(false)}
                className="h-11 rounded-xl px-4 text-sm font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                {state.cancelLabel ?? "Cancel"}
              </button>
              <button
                type="submit"
                data-autofocus
                disabled={busy}
                className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 ${
                  state.danger
                    ? "bg-rose-600 hover:bg-rose-500 focus-visible:ring-rose-400"
                    : "bg-violet-600 hover:bg-violet-500 focus-visible:ring-violet-400"
                }`}
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {state.confirmLabel}
              </button>
            </div>
          </form>
        )}
      </Dialog>
    </ConfirmContext.Provider>
  );
}

/** Ask the person to confirm in a themed dialog; resolves true when they do */
export function useConfirm(): ConfirmFn {
  const ctx = React.useContext(ConfirmContext);
  return React.useCallback<ConfirmFn>(
    (options) => (ctx ? ctx(options) : Promise.resolve(window.confirm(options.title))),
    [ctx],
  );
}
