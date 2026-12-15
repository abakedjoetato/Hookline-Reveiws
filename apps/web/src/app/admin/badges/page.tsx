"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Role } from "@platform/types";
import type { AdminBadgeAward, AdminBadgePerson, AdminBuiltInBadge, AdminCustomBadge, BadgeAudience } from "@platform/types";
import { Archive, ArchiveRestore, ArrowLeft, Award, Loader2, Plus, RotateCcw, Search, UserPlus, X } from "lucide-react";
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
      return true;
    } catch (e: any) {
      setError(e?.message || "That didn't work");
      return false;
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
                No custom badges yet. Make one above, then pick who gets it from the list.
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
  run: (fn: () => Promise<unknown>, done: string) => Promise<boolean>;
}) {
  const [awards, setAwards] = React.useState<AdminBadgeAward[] | null>(null);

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
          <AwardPicker
            badge={badge}
            haveIds={new Set((awards ?? []).map((a) => a.userId))}
            onGive={(ids, note) =>
              run(
                () => api.admin.awardBadgeToMany(badge.id, ids, note),
                `${badge.name} given to ${ids.length} ${ids.length === 1 ? "person" : "people"}.`,
              )
            }
          />
          <h4 className="pt-1 text-xs font-bold uppercase tracking-wider text-zinc-400">
            Has this badge{awards ? ` (${awards.length})` : ""}
          </h4>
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

/**
 * Everyone A to Z with tick boxes: search, tick as many people as you like,
 * then give the badge to all of them at once. People who already have it are marked.
 */
function AwardPicker({
  badge,
  haveIds,
  onGive,
}: {
  badge: AdminCustomBadge;
  haveIds: Set<string>;
  onGive: (userIds: string[], note: string) => Promise<boolean>;
}) {
  const [people, setPeople] = React.useState<AdminBadgePerson[] | null>(null);
  const [query, setQuery] = React.useState("");
  const [hostsOnly, setHostsOnly] = React.useState(badge.audience === "HOST");
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [note, setNote] = React.useState("");
  const [giving, setGiving] = React.useState(false);

  React.useEffect(() => {
    api.admin.getBadgePeople().then(setPeople).catch(() => setPeople([]));
  }, []);

  const q = query.trim().replace(/^@/, "").toLowerCase();
  const shown = (people ?? []).filter(
    (p) =>
      (!hostsOnly || p.isHost) &&
      (!q || p.displayName.toLowerCase().includes(q) || p.username.toLowerCase().includes(q)),
  );
  const pickable = shown.filter((p) => !haveIds.has(p.userId));
  const allShownPicked = pickable.length > 0 && pickable.every((p) => picked.has(p.userId));

  const toggle = (id: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAllShown = () =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (allShownPicked) pickable.forEach((p) => next.delete(p.userId));
      else pickable.forEach((p) => next.add(p.userId));
      return next;
    });

  // A, B, C… headings
  let lastLetter = "";

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/60">
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 p-3">
        <div className="relative flex-1 min-w-48">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name or @username"
            aria-label="Filter people"
            className="h-9 w-full rounded-lg border border-zinc-700 bg-zinc-950 pl-8 pr-3 text-sm text-zinc-100"
          />
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
          <input type="checkbox" checked={hostsOnly} onChange={(e) => setHostsOnly(e.target.checked)} className="accent-amber-500" />
          Hosts only
        </label>
        <button
          type="button"
          onClick={toggleAllShown}
          disabled={!pickable.length}
          className="h-9 px-3 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
        >
          {allShownPicked ? "Untick all shown" : `Tick all shown (${pickable.length})`}
        </button>
      </div>

      {!people ? (
        <div className="p-4">
          <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />
        </div>
      ) : shown.length === 0 ? (
        <p className="p-4 text-xs text-zinc-500">{hostsOnly && !q ? "No hosts yet. Untick Hosts only to see everyone." : "No one matches."}</p>
      ) : (
        <ul className="max-h-80 overflow-y-auto py-1" aria-label="People to give the badge to">
          {shown.map((p) => {
            const has = haveIds.has(p.userId);
            const letter = (p.displayName.charAt(0) || "#").toUpperCase();
            const heading = letter !== lastLetter;
            lastLetter = letter;
            return (
              <React.Fragment key={p.userId}>
                {heading && (
                  <li aria-hidden className="sticky top-0 z-10 bg-zinc-950/95 px-3 pt-2 pb-1 text-[10px] font-black tracking-widest text-amber-400/80">
                    {/[A-Z]/.test(letter) ? letter : "#"}
                  </li>
                )}
                <li>
                  <label
                    className={`flex items-center gap-3 px-3 py-1.5 ${has ? "opacity-60" : "cursor-pointer hover:bg-zinc-900"} ${
                      picked.has(p.userId) ? "bg-amber-500/10" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={has || picked.has(p.userId)}
                      disabled={has}
                      onChange={() => toggle(p.userId)}
                      aria-label={`Give to ${p.displayName}`}
                      className="h-4 w-4 accent-amber-500"
                    />
                    <PersonAvatar url={p.avatarUrl} name={p.displayName} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-zinc-100">{p.displayName}</span>
                      <span className="block truncate text-[11px] text-zinc-500">@{p.username}</span>
                    </span>
                    {p.isHost && <span className="text-[10px] font-bold uppercase text-amber-300">Host</span>}
                    {has && <span className="text-[10px] font-bold uppercase text-emerald-300">Has it</span>}
                  </label>
                </li>
              </React.Fragment>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800 p-3">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={200}
          placeholder="Why (optional, shown instead of the description)"
          aria-label="Reason"
          className="h-9 flex-1 min-w-48 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100"
        />
        {picked.size > 0 && (
          <button type="button" onClick={() => setPicked(new Set())} className="h-9 px-3 text-xs text-zinc-400 hover:text-zinc-200">
            Clear
          </button>
        )}
        <button
          type="button"
          disabled={!picked.size || giving}
          onClick={async () => {
            setGiving(true);
            try {
              if (await onGive([...picked], note)) {
                setPicked(new Set());
                setNote("");
              }
            } finally {
              setGiving(false);
            }
          }}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-amber-500 text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
        >
          {giving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {picked.size ? `Give to ${picked.size} ${picked.size === 1 ? "person" : "people"}` : "Tick people to give the badge"}
        </button>
      </div>
    </div>
  );
}

function PersonAvatar({ url, name }: { url: string | null; name: string }) {
  const [broken, setBroken] = React.useState(false);
  if (url && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" onError={() => setBroken(true)} className="h-7 w-7 shrink-0 rounded-full object-cover" />;
  }
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-xs font-bold text-zinc-300">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
