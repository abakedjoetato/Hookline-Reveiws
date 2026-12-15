"use client";

import * as React from "react";
import Link from "next/link";
import { AdminUserDetail, AdminUserSummary, Role } from "@platform/types";
import { ArrowLeft, Ban, Loader2, LogOut, MailCheck, Search, ShieldAlert, Trash2, UserCheck, UserX, X } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { UserRecognition } from "@/components/admin/UserRecognition";
import { api } from "@/lib/api";
import { ArtistLinkChip } from "@/components/MusicLink";

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "bg-emerald-500/15 text-emerald-300 border-emerald-600/40",
  PENDING_EMAIL_VERIFICATION: "bg-zinc-700/40 text-zinc-300 border-zinc-600",
  SUSPENDED: "bg-amber-500/15 text-amber-300 border-amber-600/40",
  BANNED: "bg-rose-500/15 text-rose-300 border-rose-600/40",
  DEACTIVATED: "bg-zinc-800 text-zinc-400 border-zinc-700",
};
const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Active",
  PENDING_EMAIL_VERIFICATION: "Unverified",
  SUSPENDED: "Suspended",
  BANNED: "Banned",
  DEACTIVATED: "Deleted",
};

type Confirm =
  | { kind: "suspend" | "unsuspend" | "signout" | "ban" | "delete" }
  | { kind: "artist"; artistId: string; artistName: string };

/** Admin: find people (by name, email or artist name), and suspend, ban or remove them or their artists. */
export default function AdminUsersPage() {
  const { user, isLoading } = useAuth();
  const isAdmin = user?.roles?.includes(Role.OWNER_ADMIN) || user?.roles?.includes(Role.MODERATOR);
  const isOwner = user?.roles?.includes(Role.OWNER_ADMIN);

  const [search, setSearch] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [list, setList] = React.useState<{ items: AdminUserSummary[]; total: number; limit: number } | null>(null);
  const [listError, setListError] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await api.admin.getUsers({ search: search.trim() || undefined, accountStatus: status || undefined, page, limit: 25 });
      setList(res);
      setListError(null);
    } catch (e: any) {
      setListError(e?.message || "Couldn't load users");
    }
  }, [search, status, page]);

  React.useEffect(() => {
    if (!isAdmin) return;
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load, isAdmin]);

  if (isLoading) return <Loader2 className="h-8 w-8 animate-spin text-violet-500 mx-auto mt-24" />;
  if (!isAdmin) {
    return (
      <div className="text-center py-24 space-y-3">
        <ShieldAlert className="h-8 w-8 text-rose-400 mx-auto" />
        <p className="text-zinc-300">You need an admin account to manage users.</p>
      </div>
    );
  }

  const pages = list ? Math.max(1, Math.ceil(list.total / list.limit)) : 1;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin" className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200">
          <ArrowLeft className="h-3.5 w-3.5" /> Admin
        </Link>
        <h1 className="mt-2 text-2xl sm:text-3xl font-bold text-zinc-50">Users & artists</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Search by name, email, username or artist name. Open someone to suspend, ban or remove them, or remove one of their artists.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <label className="relative flex-1">
          <span className="sr-only">Search users</span>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Name, email, @username or artist name"
            className="w-full h-11 pl-10 pr-3 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
          />
        </label>
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
          className="h-11 px-3 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="PENDING_EMAIL_VERIFICATION">Unverified</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="BANNED">Banned</option>
        </select>
      </div>

      {listError && <p className="text-sm text-rose-400">{listError}</p>}

      <div className="rounded-xl border border-zinc-800 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-zinc-900 text-left text-xs uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-3 font-semibold">User</th>
              <th className="px-4 py-3 font-semibold hidden md:table-cell">Email</th>
              <th className="px-4 py-3 font-semibold hidden sm:table-cell">Artists</th>
              <th className="px-4 py-3 font-semibold hidden lg:table-cell">Submissions</th>
              <th className="px-4 py-3 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800">
            {!list ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center">
                  <Loader2 className="h-5 w-5 animate-spin text-zinc-500 mx-auto" />
                </td>
              </tr>
            ) : list.items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-zinc-500">No one matches that search.</td>
              </tr>
            ) : (
              list.items.map((u) => (
                <tr
                  key={u.id}
                  onClick={() => setSelectedId(u.id)}
                  className="cursor-pointer hover:bg-zinc-900/70 focus-within:bg-zinc-900/70"
                >
                  <td className="px-4 py-3">
                    <button type="button" className="text-left" onClick={() => setSelectedId(u.id)}>
                      <span className="block font-semibold text-zinc-100">{u.displayName}</span>
                      <span className="block text-xs text-zinc-500">
                        @{u.username}
                        {u.isHost && <span className="ml-2 text-amber-300">Host</span>}
                        {u.isAdmin && <span className="ml-2 text-violet-300">Admin</span>}
                      </span>
                    </button>
                  </td>
                  <td className="px-4 py-3 text-zinc-400 hidden md:table-cell">{u.email}</td>
                  <td className="px-4 py-3 text-zinc-300 tabular-nums hidden sm:table-cell">{u.artistIdentityCount}</td>
                  <td className="px-4 py-3 text-zinc-300 tabular-nums hidden lg:table-cell">{u.submissionCount}</td>
                  <td className="px-4 py-3">
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${STATUS_STYLE[u.accountStatus] ?? STATUS_STYLE.ACTIVE}`}>
                      {STATUS_LABEL[u.accountStatus] ?? u.accountStatus}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {list && pages > 1 && (
        <div className="flex items-center justify-between text-sm text-zinc-400">
          <span>{list.total} people</span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="h-9 px-3 rounded-lg border border-zinc-800 disabled:opacity-40">
              Previous
            </button>
            <span className="h-9 inline-flex items-center px-2">
              {page} / {pages}
            </span>
            <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="h-9 px-3 rounded-lg border border-zinc-800 disabled:opacity-40">
              Next
            </button>
          </div>
        </div>
      )}

      {selectedId && (
        <UserDrawer
          userId={selectedId}
          isOwner={Boolean(isOwner)}
          selfId={user!.id}
          onClose={() => setSelectedId(null)}
          onChanged={load}
        />
      )}
    </div>
  );
}

function UserDrawer({
  userId,
  isOwner,
  selfId,
  onClose,
  onChanged,
}: {
  userId: string;
  isOwner: boolean;
  selfId: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = React.useState<AdminUserDetail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [verifying, setVerifying] = React.useState(false);
  const [confirm, setConfirm] = React.useState<Confirm | null>(null);

  const reload = React.useCallback(async () => {
    try {
      setDetail(await api.admin.getUser(userId));
    } catch (e: any) {
      setError(e?.message || "Couldn't load this user");
    }
  }, [userId]);

  React.useEffect(() => {
    reload();
  }, [reload]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const isSelf = userId === selfId;
  const status = detail?.accountStatus;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="User details">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="relative h-full w-full max-w-xl bg-zinc-950 border-l border-zinc-800 overflow-y-auto">
        <header className="sticky top-0 z-10 flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-800 bg-zinc-950">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-zinc-50 truncate">{detail?.displayName ?? "…"}</h2>
            {detail && (
              <p className="text-xs text-zinc-400 truncate">
                @{detail.username} · {detail.email} · joined {new Date(detail.createdAt).toLocaleDateString()}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg text-zinc-400 hover:bg-zinc-800" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="p-5 space-y-6">
          {error && <p className="text-sm text-rose-400">{error}</p>}
          {notice && <p className="text-sm text-emerald-400" role="status">{notice}</p>}
          {!detail ? (
            !error && <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
          ) : (
            <>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`text-xs font-semibold px-2 py-0.5 rounded border ${STATUS_STYLE[detail.accountStatus] ?? ""}`}>
                  {STATUS_LABEL[detail.accountStatus] ?? detail.accountStatus}
                </span>
                {detail.roles.map((r) => (
                  <span key={r} className="text-[11px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">
                    {r.replace(/_/g, " ").toLowerCase()}
                  </span>
                ))}
                <span
                  className={`text-[11px] px-2 py-0.5 rounded border ${
                    detail.emailVerified
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                  }`}
                >
                  {detail.emailVerified ? "Email verified" : "Email not verified"}
                </span>
              </div>

              {!detail.emailVerified && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                  <p className="text-xs text-zinc-300">
                    Their verification email may not have reached them. You can verify their email for them.
                  </p>
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={async () => {
                      setVerifying(true);
                      setError(null);
                      try {
                        const res = await api.admin.moderateUser(detail.id, { action: "VERIFY_EMAIL", reason: "Verified by an admin" });
                        setNotice(res.message || "Email marked as verified");
                        await reload();
                      } catch (e) {
                        setError((e as { message?: string })?.message || "Couldn't verify their email");
                      } finally {
                        setVerifying(false);
                      }
                    }}
                    className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {verifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MailCheck className="h-3.5 w-3.5" />}
                    Mark email verified
                  </button>
                </div>
              )}

              {/* Top Host and badges */}
              <section className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
                <UserRecognition userId={detail.id} username={detail.username} />
              </section>

              {/* Account actions */}
              <section className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Account</h3>
                {isSelf ? (
                  <p className="text-sm text-zinc-500">This is your account.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {status === "SUSPENDED" ? (
                      <ActionButton icon={<UserCheck className="h-4 w-4" />} onClick={() => setConfirm({ kind: "unsuspend" })}>
                        Lift suspension
                      </ActionButton>
                    ) : status !== "BANNED" && status !== "DEACTIVATED" ? (
                      <ActionButton icon={<UserX className="h-4 w-4" />} tone="amber" onClick={() => setConfirm({ kind: "suspend" })}>
                        Suspend
                      </ActionButton>
                    ) : null}
                    <ActionButton icon={<LogOut className="h-4 w-4" />} onClick={() => setConfirm({ kind: "signout" })}>
                      Sign out everywhere
                    </ActionButton>
                    {status !== "BANNED" && status !== "DEACTIVATED" && (
                      <ActionButton icon={<Ban className="h-4 w-4" />} tone="rose" onClick={() => setConfirm({ kind: "ban" })}>
                        Ban from TheQueue
                      </ActionButton>
                    )}
                    {isOwner && status !== "DEACTIVATED" && (
                      <ActionButton icon={<Trash2 className="h-4 w-4" />} tone="rose" onClick={() => setConfirm({ kind: "delete" })}>
                        Delete account
                      </ActionButton>
                    )}
                  </div>
                )}
              </section>

              {/* Artists */}
              <section className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Artists ({detail.artistIdentities.length})
                </h3>
                {detail.artistIdentities.length === 0 ? (
                  <p className="text-sm text-zinc-500">No artist identities.</p>
                ) : (
                  <ul className="divide-y divide-zinc-800 border border-zinc-800 rounded-lg">
                    {detail.artistIdentities.map((a) => (
                      <li key={a.id} className="flex items-center gap-3 px-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-zinc-100 truncate">
                            {a.artistName}
                            {a.isDefault && <span className="ml-2 text-[10px] text-zinc-500 uppercase">default</span>}
                          </p>
                          <ArtistLinkChip url={a.spotifyUrl} artistName={a.artistName} size="xs" />
                        </div>
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => setConfirm({ kind: "artist", artistId: a.id, artistName: a.artistName })}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold text-rose-300 hover:bg-rose-950/50"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Remove artist
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Recent submissions */}
              <section className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Recent submissions</h3>
                {detail.recentSubmissions.length === 0 ? (
                  <p className="text-sm text-zinc-500">None yet.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {detail.recentSubmissions.slice(0, 10).map((s) => (
                      <li key={s.id} className="text-sm flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-zinc-200">
                          {s.songName} <span className="text-zinc-500">· {s.artistName} → {s.stationName}</span>
                        </span>
                        <span className="text-[11px] text-zinc-500 shrink-0">{new Date(s.submittedAt).toLocaleDateString()}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>

        {confirm && detail && (
          <ConfirmDialog
            confirm={confirm}
            name={detail.displayName}
            onClose={() => setConfirm(null)}
            onDone={async (message) => {
              setConfirm(null);
              setNotice(message);
              await reload();
              onChanged();
            }}
            userId={userId}
          />
        )}
      </div>
    </div>
  );
}

function ActionButton({
  icon,
  tone = "default",
  onClick,
  children,
}: {
  icon: React.ReactNode;
  tone?: "default" | "amber" | "rose";
  onClick: () => void;
  children: React.ReactNode;
}) {
  const tones = {
    default: "border-zinc-700 text-zinc-200 hover:bg-zinc-800",
    amber: "border-amber-700/60 text-amber-200 hover:bg-amber-950/40",
    rose: "border-rose-700/60 text-rose-200 hover:bg-rose-950/40",
  };
  return (
    <button type="button" onClick={onClick} className={`inline-flex items-center gap-2 h-10 px-3 rounded-lg border text-sm font-semibold ${tones[tone]}`}>
      {icon}
      {children}
    </button>
  );
}

const COPY: Record<string, { title: string; body: string; button: string; danger: boolean }> = {
  suspend: {
    title: "Suspend {name}?",
    body: "They're signed out and can't sign in until you lift the suspension. Nothing is deleted.",
    button: "Suspend",
    danger: false,
  },
  unsuspend: { title: "Lift {name}'s suspension?", body: "They'll be able to sign in again.", button: "Lift suspension", danger: false },
  signout: { title: "Sign {name} out everywhere?", body: "Ends all their sessions. They can sign back in.", button: "Sign out", danger: false },
  ban: {
    title: "Ban {name} from TheQueue?",
    body: "Permanent. They're signed out, can't sign in or submit anywhere, and their uploaded audio and images are deleted. Use Suspend if you might want to undo this.",
    button: "Ban permanently",
    danger: true,
  },
  delete: {
    title: "Delete {name}'s account?",
    body: "Closes the account and deletes their uploaded media. This can't be undone.",
    button: "Delete account",
    danger: true,
  },
  artist: {
    title: "Remove the artist \"{artist}\"?",
    body: "The artist disappears from their profile and can't be used for new submissions. Their tracks stay in their library without this artist name. The account itself isn't affected.",
    button: "Remove artist",
    danger: true,
  },
};

function ConfirmDialog({
  confirm,
  name,
  userId,
  onClose,
  onDone,
}: {
  confirm: Confirm;
  name: string;
  userId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const copy = COPY[confirm.kind];
  const artistName = confirm.kind === "artist" ? confirm.artistName : "";
  const [reason, setReason] = React.useState("");
  const [userMessage, setUserMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const needsReason = confirm.kind !== "delete";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (needsReason && !reason.trim()) {
      setError("Add a short reason for the audit log");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      switch (confirm.kind) {
        case "suspend":
          await api.admin.moderateUser(userId, { action: "SUSPEND", reason: reason.trim() });
          return onDone(`${name} is suspended.`);
        case "unsuspend":
          await api.admin.moderateUser(userId, { action: "UNSUSPEND", reason: reason.trim() });
          return onDone(`${name} can sign in again.`);
        case "signout":
          await api.admin.moderateUser(userId, { action: "REVOKE_SESSIONS", reason: reason.trim() });
          return onDone(`${name} was signed out everywhere.`);
        case "ban":
          await api.admin.banUser(userId, {
            internalReason: reason.trim(),
            userVisibleReason: userMessage.trim() || undefined,
          });
          return onDone(`${name} is banned.`);
        case "delete":
          await api.admin.deleteUser(userId);
          return onDone(`${name}'s account was deleted.`);
        case "artist": {
          const res = await api.admin.removeArtist(userId, confirm.artistId, reason.trim());
          return onDone(res.message);
        }
      }
    } catch (err: any) {
      setError(err?.message || "That didn't work");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-label={copy.title}>
      <button type="button" aria-label="Cancel" onClick={onClose} className="absolute inset-0 bg-black/70" />
      <form onSubmit={submit} className="relative w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4 shadow-2xl">
        <h3 className="text-lg font-bold text-zinc-50">{copy.title.replace("{name}", name).replace("{artist}", artistName)}</h3>
        <p className="text-sm text-zinc-400">{copy.body}</p>
        {needsReason && (
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-zinc-300">Reason (kept in the audit log)</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              autoFocus
              className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
            />
          </label>
        )}
        {confirm.kind === "ban" && (
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-zinc-300">Message they'll see (optional)</span>
            <input
              value={userMessage}
              onChange={(e) => setUserMessage(e.target.value)}
              maxLength={500}
              placeholder="Your account has been banned for breaking the platform rules."
              className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-violet-500"
            />
          </label>
        )}
        {error && <p className="text-sm text-rose-400">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg text-sm font-semibold text-zinc-300 hover:bg-zinc-800">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className={`inline-flex items-center gap-2 h-10 px-5 rounded-lg text-sm font-bold text-white disabled:opacity-50 ${
              copy.danger ? "bg-rose-600 hover:bg-rose-500" : "bg-violet-600 hover:bg-violet-500"
            }`}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {copy.button}
          </button>
        </div>
      </form>
    </div>
  );
}
