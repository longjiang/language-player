# Video Player

Watch videos with interactive dual subtitles — click any word to see its definition and save it to your vocabulary list.

## How It Works

The video player opens when you click any video card on the [{$title.explore}](/docs/media/explore) page, from your [{$title.watch_history}](/docs/media/watch-history), from the [{$title.tv_shows}](/docs/media/tv-shows) page, or the [{$action.search}](/docs/media/search) page.

The page embeds the YouTube video and displays interactive subtitles in a separate transcript panel beside or below the video. The player synchronizes with the transcript — as the video plays, the current subtitle line is highlighted and the transcript scrolls automatically to follow along.

### Page Layout

The layout adapts to your screen size:

- **Wide screens** (≥1024px) — A two-column layout: the video, controls, and video info on the left; the transcript and queue in a panel on the right. Each side scrolls independently.
- **Narrow screens** — A single column: the video sticks to the top as you scroll through the controls, video info, and transcript below.

### Video Info

Above the controls, the page shows the video's title, view count, likes, comments, and publish date. A color-coded difficulty badge shows the {$level.exam_cefr} level (or language-specific equivalent like {$level.exam_hsk}, {$level.exam_jlpt}, or {$level.exam_topik}). The video's locale, category, and YouTube channel are shown as well.

Next to the category, you'll see the video's tags. The first three are visible — click the `…` button to show the rest. Click any tag to jump to a search for every video with that tag.

See [{$action.search}](/docs/media/search) for details on tag searches.

## {$title.transcript} Panel

The right sidebar (or the section below the video on narrow screens) has two tabs:

- **{$title.transcript}** — The interactive subtitles with clickable words
- **{$title.queue}** — Upcoming videos when watching from a list or TV show

### Interactive Words

Every word in the transcript is clickable. When you click a word, a dictionary popup appears with definitions, pronunciation, example sentences, conjugations, and more. See [{$title.dictionary}](/docs/vocab/dictionary) for details on what each entry contains.

Words you've already saved to your vocabulary list appear with a subtle yellow highlight.

Click a subtitle line (outside of any word) to seek the video to that timestamp.

### {$action.translation}

The translation toggle above the transcript switches between showing and hiding L1 translations below each L2 line. When off, you see only the L2 text.

Translations are generated automatically. A progress counter shows how many lines have been translated so far.

### {$setting.phonetics}

The phonetics toggle shows small pronunciation guides above the words:

- **{$lang.zh}** — pinyin above each character (Traditional Chinese and Literary Chinese included)
- **{$lang.yue}** — jyutping above each character
- **{$lang.ja}** — furigana above the kanji (kana are left as they are)
- **{$lang.ko}, {$lang.th}, and other languages written in their own script** — a reading in the Latin alphabet above each word, where one is available
- **Languages written in the Latin alphabet** — no guides, because the words are already readable

Toggle it off to read without pronunciation aids.

## Player Controls

The control bar sits below the video with these buttons:

| Control | What it does |
|---|---|
| **Play / Pause** | Toggle playback |
| **Previous line** | Jump to the previous subtitle line |
| **Next line** | Jump to the next subtitle line |
| **Rewind** | Go back 2 seconds |
| **Speed** | Cycle through playback speeds: 1× → 0.75× → 0.5× |
| **Seek bar** | Click anywhere on the bar to jump to that point in the video |
| **Previous video** | Go to the previous video in your queue |
| **Next video** | Go to the next video in your queue |

The previous/next video buttons only appear when you have a queue, such as from [{$title.explore}](/docs/media/explore) or [{$title.tv_shows}](/docs/media/tv-shows).

## Keyboard Shortcuts

You can control the player from your keyboard:

| Key | Action |
|---|---|
| **Space** | Play / Pause |
| **←** (left arrow) | Previous subtitle line |
| **→** (right arrow) | Next subtitle line |
| **Shift + ←** | Previous video in queue |
| **Shift + →** | Next video in queue |
| **R** | Rewind 2 seconds |

Shortcuts only work when the page has focus — they won't work while typing in a text field or when the YouTube player has captured your keyboard input. Click outside the video to return focus to the page.

## {$title.queue}

When you start watching from {$title.explore}, {$title.tv_shows}, or another list, a queue is created automatically. The **{$title.queue}** tab (next to the transcript) shows all upcoming videos as compact cards. Click any video to jump to it, or let autoplay take you through in order.

TV show episodes are numbered and grouped by series.

## Resume Playback

Your playback position is saved automatically in your browser and whenever you close the tab. When you return to a video, it picks up right where you left off. If you're logged in, your position syncs across devices.

## Tips

- Click words you don't know and save them to your vocabulary list
- Click a subtitle line to jump the video to that moment
- Use ← and → to replay lines
- Slow down playback with the speed toggle when needed
- Use the queue to watch through a TV show or channel in order
