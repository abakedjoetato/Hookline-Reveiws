import * as React from "react";
import { Headphones, ListOrdered, Upload } from "lucide-react";
import "./queue-lines.css";

const STOPS = [
  {
    icon: Upload,
    title: "Add your song",
    text: "Upload a file, or paste a link from YouTube, Spotify, Apple Music, SoundCloud, Suno and more. Once is enough.",
  },
  {
    icon: ListOrdered,
    title: "Pick a station and a line",
    text: "Every host sets their own lines. Send it free, or pay to move ahead. You see how many songs are in front of you.",
  },
  {
    icon: Headphones,
    title: "Hear it on their stream",
    text: "Watch your place move up here, then hear your song played and reviewed live on Twitch, YouTube, Kick or TikTok.",
  },
];

/**
 * How it works, as one line with three stops. The line fills in as the page
 * scrolls past it, in browsers that can tie an animation to scrolling.
 */
export function HowItRuns() {
  return (
    <ol className="qt-route">
      {STOPS.map(({ icon: Icon, title, text }) => (
        <li key={title} className="qt-route-stop">
          <span className="qt-route-dot" aria-hidden="true">
            <Icon className="h-6 w-6" />
          </span>
          <div>
            <h3 className="font-display text-xl font-bold text-zinc-50 sm:text-2xl">{title}</h3>
            <p className="mt-2 max-w-sm text-base leading-relaxed text-zinc-300">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
