# AI Drama Checker

Checks AI-made Filipino vertical drama episodes. Add videos and SRT subtitles, and it lists each problem with its time, evidence and suggested fix.

- Picture, sound, subtitle and Filipino language checks
- Listens to Filipino speech and compares it with the subtitle
- Checks lip sync
- Manual checklist and repair report

Results can be wrong, so watch each flagged part before fixing it.

## Run it on your computer

Install Python, open a terminal in this folder, and run this (on a Mac, use `python3`):

```bash
python -m http.server 8000
```

Then open `http://localhost:8000` in Chrome or Edge.

## Put it online with GitHub Pages

In this repository, open **Settings**, then **Pages**. Under **Branch**, choose `main` and `/ (root)`, then save.

## Works only inside claude.ai

**AI check this episode** and **Check AI glitches** need Claude, so they are turned off elsewhere.

## Files

| File | What it does |
|---|---|
| `index.html` | Page and design |
| `app.js` | Main program |
| `rules.js` | Subtitle, language and lip-sync rules |
| `speech-worker.js`, `speech/` | Speech listening |
| `lips-worker.js`, `lips/` | Lip-sync check |

Model credits are in `speech/NOTICE.txt`, with full license texts in `licenses/`.
