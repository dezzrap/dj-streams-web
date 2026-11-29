# DJ Streams for the web

The DJ Streams look, in any web browser: phone, tablet or computer. It plays the movies and TV shows on **DJ Media**, your Plex server, at home or away.

## How it works

- The website is just pages: pictures, styles and code. It holds **no passwords, no tokens and no server of its own**, so it can live for free on GitHub Pages.
- Each person signs in with **their own Plex account**, on Plex's own page or with a code at **plex.tv/link**. DJ Streams never sees anyone's Plex password.
- After sign-in, the person's browser talks **straight to DJ Media** through Plex's remote access, the same way the Plex app does when you're away from home. Video goes from DJ Media to the viewer with nothing in between.
- **DJ Media decides who sees what.** People only see the libraries you share with them in Plex. Anyone who isn't signed in, or whose account has no access to DJ Media, gets nothing.
- Plex Home profiles show up under "Who's watching?", and PIN-protected profiles ask for their PIN. The PIN goes only to Plex.
- The sign-in is saved in that browser only, the same way Plex's own web app saves it. **Sign out** (the round picture, top right) removes it.

## What it does

- **Choose libraries:** the first time each profile signs in on a browser, it picks which libraries to show (everything starts ticked). Unticked ones disappear from the menu, Home and search. Change it any time: round picture, top right → **Choose libraries**. This only hides libraries for that profile in that browser. Who can see what is still set by your Plex sharing.
- **Home:** a big featured title, then Continue Watching, On Deck and Recently Added.
- **Live TV:** your HDHomeRun antenna channels through Plex's DVR. A guide shows what's on now (with a progress bar) and what's next. Tap a channel to watch it. In the player, ⏮ ⏭ (or ↑ ↓ on a keyboard) change channels, and ☰ lists every channel plus picture size and quality (1080p · 8 Mbps to start; pick 720p if it buffers on a slow connection). Live plays about 12 seconds behind the broadcast, so short slow moments don't freeze the picture. Each person watching live uses one of the HDHomeRun's tuners, shared with the TVs. Live TV only shows for people Plex lets use your DVR (normally just your Plex Home). For anyone else, it simply doesn't appear.
- **DJ Streams Stats** (only for you, the owner of DJ Media: "Stats" in the top menu, or your picture → DJ Streams Stats):
  - **Now playing:** who's watching what, on which device, at home or away, whether Plex is converting the video, the quality and speed. It refreshes every 10 seconds.
  - **Server right now:** live charts of the server's processor (CPU, royal blue) and memory (RAM, orange) on one chart, and streaming data in megabits per second (green) on the chart beside it. They update every 5 seconds and keep the last 15 minutes while the page is open. Hover for the exact numbers.
  - **Totals:** plays, people, movies and episodes watched, and the busiest day.
  - **Charts:** plays per day (per month for longer ranges), by time of day and by day of the week. Hover or tap a bar for its number.
  - **Top lists:** top movies, shows, people and devices.
  - **Recent plays** and **library sizes**.
  - **Filters:** a time range (7 days to all time) and one person.
  - It uses the watch history Plex keeps itself. Plex only gives that history to the server's owner, so family and friends can't see it even if they find the page.
- **Libraries:** every movie and TV library is in the top bar (in the ☰ menu on phones). **Sort:** A to Z, Recently added, Recently released, Top rated, plus the 🎄 Christmas, Horror, Western, Family and Animated filters. TV libraries also have "Recently aired episodes". Each library remembers its sort.
- **Search** (🔍): movies, shows and episodes.
- **Movie and show pages:** Resume, Start over, Trailer, Mark watched; cast (tap a face to see everything else with that actor); seasons and episodes.
- **Player:**
  - Plays the original file when the browser can. Otherwise Plex converts it as it plays, using the server's hardware.
  - Resumes where you left off and keeps Plex updated, so Continue Watching matches on the TVs too.
  - ⚙ has subtitles, audio track (when there's more than one), picture size (Fit, Zoom, Stretch) and quality (pick a lower one on a slow connection).
  - Episodes roll into the next one after a 10-second "Up next".
  - Keys on a computer: Space = pause, ← → = back 10 s / forward 30 s, F = full screen, M = mute, Esc = back.

---

## Step 1: Check Plex remote access is on (you do this)

The website reaches DJ Media through Plex's own remote access. To check it:

1. On a computer, open **app.plex.tv** and sign in.
2. Click the **wrench** (Settings), top right.
3. Under **DJ Media** on the left, click **Remote Access**.
4. It should say, in green, **"Fully accessible outside your network"**.

If it's red, tell Claude what it says. Claude won't change Plex settings without asking.

## Step 2: Put the website on GitHub Pages (Claude does this after you say OK)

These steps publish the website, so Claude asks you first. With your OK, Claude:

1. Creates a new **public** GitHub repository, **dezzrap/dj-streams-web**. GitHub Pages is free for public repositories. The files hold no secrets: just the pages, the logo and the player library.
2. Uploads the files in this folder.
3. Turns on GitHub Pages: repository **Settings → Pages → Deploy from a branch → main / (root)**.

About a minute later the website is live at:

**https://dezzrap.github.io/dj-streams-web/**

Search engines are asked not to list it, but anyone with the address can open the sign-in page. They still can't see or play anything without a Plex account that has access to DJ Media.

## Step 3: Try it yourself

1. Open the address above in Chrome, Edge, Safari or Firefox.
2. Click **Sign in with Plex**, or go to **plex.tv/link** on your phone and type the code shown.
3. Pick your profile.
4. At home, **Chrome may ask** to let the site "connect to devices on your local network". Click **Allow**: it lets the website use the faster at-home connection to DJ Media. If you click Block, it still works, through your internet connection.

## Step 4: Give it to family and friends

1. In Plex, make sure each person has DJ Media shared with them. In app.plex.tv: **Settings → Manage Library Access**, pick the person, then tick the libraries. Only what's ticked shows up for them. For example, keep **Home Videos** unticked for friends.
2. Send them the address: **https://dezzrap.github.io/dj-streams-web/**
3. They sign in with their own Plex account (it's free at plex.tv if they don't have one).

**Put it on a phone's home screen**, so it opens like an app with the DJ Streams logo:
- iPhone or iPad (Safari): Share button → **Add to Home Screen**.
- Android (Chrome): ⋮ menu → **Add to Home screen**, or **Install app**.

## Updating it later

When Claude changes the website, it uploads the new files to the same GitHub repository (again only after you say OK). Everyone gets the new version the next time they open or refresh the page. Nothing to install.

## If something goes wrong

| What you see | What to do |
|---|---|
| "Couldn't reach DJ Media" | The server may be off, or Plex remote access may be off (Step 1). |
| "This Plex account doesn't have access to any Plex server yet" | Share DJ Media with that person (Step 4). |
| A video won't start or keeps stopping | ⚙ → **Quality** → pick 720p · 4 Mbps or lower. |
| "That PIN isn't right" | It's the profile's Plex Home PIN, the same one the TV app asks for. |
| Signed in as the wrong person | Round picture, top right → **Switch profile** or **Sign out**. |

---

## For Claude: testing on this PC

```powershell
powershell -ExecutionPolicy Bypass -File tools\serve.ps1
```

Then open http://localhost:8090/. The files are plain HTML, CSS and JavaScript, with no build step:

- `index.html`: the page shell, with a strict Content-Security-Policy (only this site's scripts; Plex over https).
- `js/plex.js`: plex.tv PIN sign-in, Home profiles and switching, finding DJ Media and racing its https connections (home network first, then internet, then relay), plus the library calls.
- `js/app.js`: the pages (address-bar router `#/home`, `#/library/<key>`, `#/item/<key>`, `#/search`, `#/actor/<id>`, `#/play/<key>`).
- `js/player.js`: plays the original file when `canPlayType` allows (mp4/webm, first audio track, no subtitles, quality "Original"). Otherwise it uses Plex's universal transcoder over HLS (`decision`, then `start.m3u8`) played by hls.js. Plex's playlist covers the whole movie and starts at `EXT-X-START`, so hls.js gets `startPosition`. The browser's own HLS player is only used where hls.js can't run (iPhone). Subtitles are burned in by Plex. Audio and subtitle choices are saved on the Plex part (`PUT /library/parts/<id>`). Progress goes to `/:/timeline` every 10 s, and the transcode is stopped on leaving.
- `vendor/hls.min.js`: hls.js 1.7.4 (Apache-2.0), from jsdelivr.
