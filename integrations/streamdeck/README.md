# TheQueue for Stream Deck

Five buttons for a host's Stream Deck:

| Button | What it does |
| --- | --- |
| Next song | Loads the next song (your queue rules apply). Its title shows how many songs are waiting. |
| Mark played | Marks the song in the player as played. |
| Skip | Skips the song in the player. |
| Submissions on/off | Opens or closes submissions. The button shows which. |
| Free line on/off | Opens or closes the free line. The button shows which. |

## Set it up on your computer

No Elgato account or Marketplace sign-in is needed.

1. In TheQueue, open **Station settings → General → Stream Deck buttons** and press **Download the Stream Deck plugin**. Open the downloaded `TheQueue.streamDeckPlugin` on the computer with your Stream Deck; the Stream Deck app installs it.
2. In the same panel press **Make a key** and copy the key (it's shown once).
3. Drag a **TheQueue** button onto a key, select it, and paste your key into **Control key**. The settings say "Connected" when it works. All TheQueue buttons on that computer share the key.

If the file won't open, copy the folder `com.thequeue.console.sdPlugin` into Stream Deck's plugins folder and restart the Stream Deck app:

- Windows: `%appdata%\Elgato\StreamDeck\Plugins\`
- Mac: `~/Library/Application Support/com.elgato.StreamDeck/Plugins/`

To stop a Stream Deck, remove its key in the same settings panel.

## How it talks to TheQueue

The plugin calls `https://thequeue.live/api/v1/control/<button>` with `Authorization: Bearer <key>`:

- `GET /control/status`: live or not, songs waiting, what's playing, and whether submissions and the free line are open.
- `POST /control/next | played | skip | toggle-submissions | toggle-free-line`

Keys are made and removed by the host and only a hash is stored. Each key can only press these buttons for its own station.

## Updating the download

The download is `apps/web/public/downloads/TheQueue.streamDeckPlugin`, a zip of the plugin folder. After changing anything in `com.thequeue.console.sdPlugin`, run `npm run pack:streamdeck` and commit the new file. Bump `Version` in `manifest.json` so the Stream Deck app replaces the old copy.

Listing it on the Elgato Marketplace is optional and isn't needed for hosts to install it.
