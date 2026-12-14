"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Role } from "@platform/types";
import type { AdminBadgeAward, AdminBuiltInBadge, AdminCustomBadge, BadgeAudience } from "@platform/types";
import { Archive, ArchiveRestore, ArrowLeft, Award, Loader2, Plus, RotateCcw, UserPlus, X } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";
import { ImageUpload, pictureTarget } from "@/components/ImageUpload";
import { BadgeIcon } from "@/components/badges/Badges";

const AUDIENCE_LABEL: Record<BadgeAudience, string> = {
  ARTIST: "Artists",
  HOST: "Hosts",
  ANY: "Artists and hosts",
};

/** Built-in badges grouped by ladder, in the order the catalogue gives them */
function groupBuiltIn(items: AdminBuiltInBadge[]) {
  const groups = new Map<string, AdminBuiltInBadge[]>();
  for (const b of items) {
    const key = b.category;
    groups.set(key, [...(groups.get(key) ?? []), b]);
  }
  return [...groups.entries()];
}

const GROUP_NAME: Record<string, string> = {
  submissions: "Songs submitted",
  plays: "Songs played on air",
  member: "Time on TheQueue",
  priority: "Priority purchases",
  chart: "Weekly Top 3",
  "chart-first": "Weekly #1",
  tips: "Tips sent",
  "host-time": "Time hosting",
  "host-plays": "Songs played as a host",
  "top-host": "Top Host",
  rating: "Host rating",
};

/** Admin: badge artwork, custom badges, and hand-awarded badges. */
export default function AdminBadgesPage() {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [data, setData] = React.useState<{ builtIn: AdminBuiltInBadge[]; custom: AdminCustomBadge[] } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);

  const isAdmin = Boolean(user?.roles?.some((r) => r === Role.OWNER_ADMIN || r === Role.MODERATOR));
  const load = React.useCallback(() => {
    api.admin
      .getBadges()
      .then(setData)
      .catch((e: any) => setError(e?.message || "Couldn't load badges"));
  }, []);

  React.useEffect(() => {
    if (isLoading) return;
    if (!isAdmin) {
      router.push("/");
      return;
    }
    load();
  }, [isLoading, isAdmin, load, router]);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(done);
      load();
    } catch (e: any) {
      setError(e?.message || "That didn't work");
    }
  };

  return (
    <div className="space-y-8 pb-12">
      <div className="space-y-1">
        <Link href="/admin" className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200">
          <ArrowLeft className="h-3.5 w-3.5" /> Admin HQ
        </Link>
        <h1 className="text-2xl font-black text-zinc-50 flex items-center gap-2">
          <Award className="h-6 w-6 text-amber-400" /> Badges
        </h1>
        <p className="text-sm text-zinc-400">
          Built-in badges are earned automatically. Upload your own artwork for any level, or make new badges and give them out by hand.
        </p>
      </div>

      {error && <p className="text-sm text-rose-400" role="alert">{error}</p>}
      {notice && <p className="text-sm text-emerald-400" role="status">{notice}</p>}

      {!data ? (
        <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      ) : (
        <>
          <section className="space-y-4" aria-labelledby="custom-heading">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 id="custom-heading" className="text-lg font-bold text-zinc-100">Your badges</h2>
            </div>
            <CreateBadgeForm onCreated={(name) => { setNotice(`"${name}" created. Award it below.`); load(); }} onError={setError} />
            {data.custom.length === 0 ? (
              <p className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-400">
                No custom badges yet. Make one above, then award it to anyone by username.
              </p>
            ) : (
              <ul className="space-y-3">
                {data.custom.map((b) => (
                  <CustomBadgeRow
                    key={b.id}
                    badge={b}
                    expanded={open === b.id}
                    onToggle={() => setOpen(open === b.id ? null : b.id)}
                    run={run}
                  />
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-4" aria-labelledby="builtin-heading">
            <div>
              <h2 id="builtin-heading" className="text-lg font-bold text-zinc-100">Built-in badges</h2>
              <p className="text-sm text-zinc-400">Upload a picture to replace the default design for that level. Reset goes back to the default.</p>
            </div>
            {groupBuiltIn(data.builtIn).map(([category, items]) => (
              <div key={category} className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
                <h3 className="text-sm font-bold text-zinc-200">
                  {GROUP_NAME[category] ?? category}
                  <span className="ml-2 text-[10px] font-semibold uppercase text-zinc-500">{AUDIENCE_LABEL[items[0].audience]}</span>
                </h3>
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((b) => (
                    <li key={b.id} className="flex items-center gap-3 rounded-lg bg-zinc-950/50 p-2.5 ring-1 ring-zinc-800">
                      <BadgeIcon badge={b} size="lg" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-zinc-100 truncate">{b.label}</p>
                        <p className="text-[10px] text-zinc-500 leading-tight">{b.description}</p>
                        <div className="mt-1.5 flex items-center gap-2">
                          <ImageUpload
                            compact
                            allowRemove={false}
                            value={null}
                            label={`artwork for ${b.label}`}
                            getTarget={pictureTarget(api, "badge", "key")}
                            onChange={(key) => {
                              if (key) run(() => api.admin.setBadgeArtwork(b.id, key), `New artwork for ${b.label}.`);
                            }}
                          />
                          {b.customArtwork && (
                            <button
                              type="button"
                              onClick={() => run(() => api.admin.setBadgeArtwork(b.id, null), `${b.label} is back to the default design.`)}
                              className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-100"
                            >
                              <RotateCcw className="h-3 w-3" /> Reset
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

function CreateBadgeForm({ onCreated, onError }: { onCreated: (name: string) => void; onError: (m: string) => void }) {
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [audience, setAudience] = React.useState<BadgeAudience>("ANY");
  const [image, setImage] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.admin.createBadge({ name, description, audience, image });
      onCreated(name.trim());
      setName("");
      setDescription("");
      setImage(null);
      setPreview(null);
    } catch (err: any) {
      onError(err?.message || "Couldn't create the badge");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 flex flex-col sm:flex-row gap-4">
      <div className="shrink-0">
        <ImageUpload
          value={preview}
          label="badge picture"
          getTarget={pictureTarget(api, "badge", "key")}
          onChange={(key, url) => {
            setImage(key);
            setPreview(url);
          }}
        />
      </div>
      <div className="flex-1 grid gap-3">
        <label className="grid gap-1 text-xs font-semibold text-zinc-300">
          Name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            required
            placeholder="e.g. Beat Battle Winner"
            className="h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100"
          />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-zinc-300">
          What it's for
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={160}
            required
            placeholder="Shown under the badge"
            className="h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100"
          />
        </label>
        <div className="flex items-end gap-3 flex-wrap">
          <label className="grid gap-1 text-xs font-semibold text-zinc-300">
            Shows on
            <select
              value={audience}
              onChange={(e) => setAudience(e.target.value as BadgeAudience)}
              className="h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100"
            >
              <option value="ANY">Profiles and host pages</option>
              <option value="ARTIST">Profiles only</option>
              <option value="HOST">Host pages only</option>
            </select>
          </label>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-amber-500 text-sm font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create badge
          </button>
        </div>
      </div>
    </form>
  );
}

function CustomBadgeRow({
  badge,
  expanded,
  onToggle,
  run,
}: {
  badge: AdminCustomBadge;
  expanded: boolean;
  onToggle: () => void;
  run: (fn: () => Promise<unknown>, done: string) => Promise<void>;
}) {
  const [awards, setAwards] = React.useState<AdminBadgeAward[] | null>(null);
  const [username, setUsername] = React.useState("");
  const [note, setNote] = React.useState("");

  const loadAwards = React.useCallback(() => {
    api.admin.getBadgeAwards(badge.id).then(setAwards).catch(() => setAwards([]));
  }, [badge.id]);

  React.useEffect(() => {
    if (expanded) loadAwards();
  }, [expanded, loadAwards, badge.awardedCount]);

  const chip = { id: badge.id, category: "custom" as const, label: badge.name, description: badge.description, tier: 3 as const, imageUrl: badge.imageUrl };

  return (
    <li className={`rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-3 ${badge.archived ? "opacity-60" : ""}`}>
      <div className="flex items-center gap-3 flex-wrap">
        <BadgeIcon badge={chip} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="font-bold text-zinc-100">
            {badge.name}
            {badge.archived && <span className="ml-2 text-[10px] uppercase text-zinc-500">Archived</span>}
          </p>
          <p className="text-xs text-zinc-400">{badge.description}</p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            {AUDIENCE_LABEL[badge.audience]} · given to {badge.awardedCount} {badge.awardedCount === 1 ? "person" : "people"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ImageUpload
            compact
            allowRemove={false}
            value={null}
            label={`picture for ${badge.name}`}
            getTarget={pictureTarget(api, "badge", "key")}
            onChange={(key) => {
              if (key) run(() => api.admin.updateBadge(badge.id, { image: key }), `New picture for ${badge.name}.`);
            }}
          />
          <button
            type="button"
            onClick={() =>
              run(
                () => api.admin.updateBadge(badge.id, { archived: !badge.archived }),
                badge.archived ? `${badge.name} is back.` : `${badge.name} archived. It no longer shows on anyone's page.`,
              )
            }
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            {badge.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
            {badge.archived ? "Restore" : "Archive"}
          </button>
          {!badge.archived && (
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={expanded}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-amber-500/50 text-xs font-semibold text-amber-200 hover:bg-amber-500/10"
            >
              <UserPlus className="h-3.5 w-3.5" /> Award
            </button>
          )}
        </div>
      </div>

      {expanded && !badge.archived && (
        <div className="space-y-3 border-t border-zinc-800 pt-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const who = username.trim().replace(/^@/, "");
              run(() => api.admin.awardBadge(badge.id, who, note), `${badge.name} given to @${who}.`).then(() => {
                setUsername("");
                setNote("");
              });
            }}
            className="flex gap-2 flex-wrap"
          >
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              placeholder="@username"
              aria-label="Username to award"
              className="h-9 w-44 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100"
            />
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              placeholder="Why (optional, shown instead of the description)"
              aria-label="Reason"
              className="h-9 flex-1 min-w-48 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100"
            />
            <button type="submit" className="h-9 px-4 rounded-lg bg-amber-500 text-xs font-bold text-zinc-950 hover:bg-amber-400">
              Give badge
            </button>
          </form>
          {!awards ? (
            <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />
          ) : awards.length === 0 ? (
            <p className="text-xs text-zinc-500">Nobody has this badge yet.</p>
          ) : (
            <ul className="divide-y divide-zinc-800" aria-label={`People with ${badge.name}`}>
              {awards.map((a) => (
                <li key={a.userId} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <Link href={`/profile/${a.username}`} className="text-sm font-semibold text-zinc-100 hover:underline">
                      {a.displayName} <span className="text-zinc-500 font-normal">@{a.username}</span>
                    </Link>
                    {a.note && <p className="text-[11px] text-zinc-400">{a.note}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => run(() => api.admin.revokeBadge(badge.id, a.userId), `Taken back from @${a.username}.`)}
                    className="inline-flex items-center gap-1 text-xs text-rose-300 hover:text-rose-200"
                  >
                    <X className="h-3.5 w-3.5" /> Take back
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}
