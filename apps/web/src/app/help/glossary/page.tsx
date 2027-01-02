import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "What the words mean · TheQueue",
  description: "Plain explanations of the words used on TheQueue: free line, priority tiers, boosts, skips, up next, picks of the night and more.",
};

interface Term {
  term: string;
  meaning: string;
}

const SECTIONS: { title: string; terms: Term[] }[] = [
  {
    title: "Sending songs",
    terms: [
      { term: "Live", meaning: "A host's stream on TikTok, Twitch, YouTube or Kick, while their TheQueue station takes songs. Songs are sent on the station page." },
      { term: "Queue", meaning: "The songs waiting to be played in a live, in the order the host will play them." },
      { term: "Free line", meaning: "The free way in. Songs wait their turn behind any paid songs, in the order they were sent." },
      { term: "Priority tier", meaning: "A price a host sets (for example $5 Gold) that moves a song ahead of the free line. Higher tiers play before lower ones." },
      { term: "Boost", meaning: "Paying to move a song that's already waiting into a priority tier. You can boost your own song or someone else's." },
      { term: "Skip", meaning: "A free move-up the host hands out. A random free-line song jumps into a priority tier." },
      { term: "Skip sale", meaning: "A host's short-time discount on priority tiers, shown as a countdown on the station page." },
      { term: "Sending without an account", meaning: "When a host allows it, you can send a song link to the free line with just your name and email. Some hosts take song files this way too, up to 50 MB." },
    ],
  },
  {
    title: "While the host plays",
    terms: [
      { term: "Up next", meaning: "The song that plays after the current one. The host can move any waiting song up next." },
      { term: "Played", meaning: "A song the host finished. Songs played for 2 minutes or more count toward the artist's play totals." },
      { term: "Skipped", meaning: "A song the host moved past without finishing. It goes to history, and the host can put it back." },
      { term: "History", meaning: "Songs that were played, skipped or removed in this live." },
      { term: "Pick of the night", meaning: "Up to 3 songs a host stars in a live as their favourites. Picks show on the station page and earn the artist badges." },
      { term: "Song Wars", meaning: "Song battles the host can run, where viewers vote between songs." },
      { term: "Song alerts", meaning: "A note in your bell when your song is up next, playing, played or skipped. You can turn these off in your account preferences." },
    ],
  },
  {
    title: "For hosts",
    terms: [
      { term: "Host console", meaning: "The host's control panel: the queue, the player and the side panel." },
      { term: "Queue rules", meaning: "Optional rules for which song loads when you press Next, like giving the free line a turn after a run of paid songs." },
      { term: "Pass the queue", meaning: "When you end early, offer your waiting free-line songs to a host who is live now. Paid songs stay with you." },
      { term: "Carry over", meaning: "Songs still waiting when a live ends move into your next live." },
      { term: "Overlay", meaning: "A browser source for OBS or TikTok Live Studio that shows the song playing, up next and alerts on your stream." },
      { term: "Moderator", meaning: "Someone you trust to remove songs or move them up next during your live." },
      { term: "Presets", meaning: "Saved Go Live setups you can pick in one tap." },
      { term: "Control key", meaning: "A private key that lets TheQueue's Stream Deck buttons press Next, Played and Send to History for you." },
      { term: "Recap", meaning: "How a live went: time on air, songs, artists, earnings, waits and more." },
    ],
  },
];

/** Plain explanations of TheQueue's words, for hosts and artists */
export default function GlossaryPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-8 pb-16">
      <div className="space-y-1">
        <h1 className="text-2xl font-black text-zinc-50">What the words mean</h1>
        <p className="text-sm text-zinc-400">
          The words you'll see on TheQueue, in plain language. Something missing?{" "}
          <Link href="/terms" className="text-violet-300 hover:underline">
            See the terms
          </Link>{" "}
          for how payments and refunds work.
        </p>
      </div>
      {SECTIONS.map((s) => (
        <section key={s.title} aria-labelledby={`g-${s.title}`} className="space-y-3">
          <h2 id={`g-${s.title}`} className="text-sm font-bold uppercase tracking-wider text-zinc-400">
            {s.title}
          </h2>
          <dl className="divide-y divide-zinc-800 rounded-xl border border-zinc-800">
            {s.terms.map((t) => (
              <div key={t.term} id={t.term.toLowerCase().replace(/[^a-z0-9]+/g, "-")} className="grid gap-1 px-4 py-3 sm:grid-cols-[12rem_1fr]">
                <dt className="text-sm font-semibold text-zinc-100">{t.term}</dt>
                <dd className="text-sm text-zinc-300">{t.meaning}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
