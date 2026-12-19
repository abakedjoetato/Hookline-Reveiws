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

1. In TheQueue, open **Station settings → General → Stream Deck buttons** and press **Make a key**. Copy the key (it's shown once).
2. Copy the folder `com.thequeue.console.sdPlugin` into Stream Deck's plugins folder, then restart the Stream Deck app:
   - Windows: `%appdata%\Elgato\StreamDeck\Plugins\`
   - Mac: `~/Library/Application Support/com.elgato.StreamDeck/Plugins/`
3. Drag a **TheQueue** button onto a key, select it, and paste your key into **Control key**. The settings say "Connected" when it works. All TheQueue buttons on that computer share the key.

To stop a Stream Deck, remove its key in the same settings panel.

## How it talks to TheQueue

The plugin calls `https://thequeue.live/api/v1/control/<button>` with `Authorization: Bearer <key>`:

- `GET /control/status`: live or not, songs waiting, what's playing, and whether submissions and the free line are open.
- `POST /control/next | played | skip | toggle-submissions | toggle-free-line`

Keys are made and removed by the host and only a hash is stored. Each key can only press these buttons for its own station.

## Sharing it with other hosts

To offer the plugin to everyone, it can be packed into a `.streamDeckPlugin` file with Elgato's CLI (`streamdeck pack com.thequeue.console.sdPlugin`) and handed out, or sent to the Elgato Marketplace. Publishing needs an Elgato Marketplace account and accepting Elgato's terms, so that step is the owner's to take.
