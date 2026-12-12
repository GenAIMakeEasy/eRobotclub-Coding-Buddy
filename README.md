# R Block Coding Buddy

An AI helper for a robotics club. Students use it to write
[ROBOTIS R+](https://www.robotis.com/) **R Block** programs for Ollo robots.
You run it on one computer (ours is a Mac mini). Students open it on the school
wifi, or from anywhere through a Cloudflare Tunnel.

A student picks **Build** ("write me a program") or **Debug** ("mine doesn't
work") and says what they need. They can add a photo of the course or robot.
The app answers with real R Block blocks and a short explanation.

## How it works

<table>
<tr>
<td width="50%" valign="top">

<img src="docs/screenshots/01-entry.png" width="420" alt="Start screen with Build, Debug, Economy mode, Voice replies and language choice">

**1. Start.** Pick **Build** or **Debug**. Turn on Economy mode or Voice
replies if you want them. Choose English, Bahasa Malaysia or 中文.

</td>
<td width="50%" valign="top">

<img src="docs/screenshots/02-program-part-1.png" width="420" alt="Part 1 of 15: variable and function blocks, highlighted in yellow">

**2. First part.** The robot face and a short summary appear. The program
starts with a few blocks, marked in yellow.

</td>
</tr>
<tr>
<td width="50%" valign="top">

<img src="docs/screenshots/03-program-part-2.png" width="420" alt="Part 2 of 15: the forward move is added and highlighted">

**3. Next part.** Tap **Next part** to add more. Here it is the forward move.
Earlier blocks stay on screen.

</td>
<td width="50%" valign="top">

<img src="docs/screenshots/04-program-main-loop.png" width="420" alt="The end of the program: else if checks on the IR sensors, each calling a function">

**4. Full program.** Keep tapping, or tap **Show all**. This is the end of it:
the robot checks its IR sensors and calls the matching move.

</td>
</tr>
</table>

**Build** gives a whole program, shown one part at a time so students can copy
it into R+ step by step. If the goal is not clear, the app asks first.

**Debug** takes a description of the problem, and a photo if you have one. It
asks one question at most, then explains the fix.

Also in the app:

- **Robot face.** It greets the student and shows when it is thinking, happy,
  or has found a problem.
- **Voice replies.** Reads short messages aloud, such as "Then we add this."
  It does not read out the blocks. Needs an ElevenLabs key.
- **Economy mode.** Gives a ready-made sample right away, without waiting for
  the AI. Handy when many students ask at once. Students can then ask for
  changes.
- **Three languages.** English, Bahasa Malaysia and 中文. Block names stay in
  English because R+ shows them that way.
- **Block check.** Every answer is checked against the real R Block list and
  nesting rules. If it is broken, the app asks the AI again.
- **Admin page** (`/admin.html`, password needed). Change the AI model, edit
  prompts, manage skills and view error logs.

## Student levels and block references

In **Admin → Manage student levels**, an admin can add, edit and remove
levels (for example *Spark* and *Excel*). Students pick one from a dropdown
before asking, and the level's prompt is added to the system prompt for that
student.

Each level can also be given specific **directory context** entries (the R
Block reference text, one key per directory tab such as Control or Motion).
A level that picks tabs may only use those tabs' blocks: the model's answer
format is limited to them, and the prompt says so. "Set as default", "Recover
to default" and "Reset factory" manage the default copy
(`vendor/r-block-directory.md`; the original is kept in
`vendor/r-block-directory.factory.md`).

## Knowledge pack (get it from HQ)

The block list, prompts, skills and student levels are **not in the public
code**. HQ shares them privately as a *knowledge pack*, a folder named
`to_provide/`. The app will not start without it, because it needs the block
list to check answers.

**Ask for the `to_provide` folder**, then copy its `vendor` and `data` folders
into the repo root:

| In the pack | Put it at | Needed? | What it does |
|---|---|---|---|
| `vendor/r-block-directory.md` | `vendor/r-block-directory.md` | **Required** | The block catalogue: every block name and its exact text. Its checksum is verified at startup, so use HQ's file unchanged. |
| `vendor/r-block-directory.factory.md` | `vendor/r-block-directory.factory.md` | For Admin → "Reset factory" | The untouched original copy. |
| `vendor/prompts/*.txt` (9 files: `system_template`, `build_extra`, `debug_extra`, `skill_context_prefix`, `level_context_prefix`, `level_blocks_note`, `no_variables_note`, `use_variables_note`, `use_functions_note`) | `vendor/prompts/` | Optional | The real instructions sent to the model. Without them the app uses the short generic defaults in `app/llm/pipeline/prompts.py`. |
| `data/skills.json` | `data/skills.json` | Optional | The skill library (strategy patterns such as Line Following). Without it the library is empty; admins can edit it in Admin → skills. |
| `data/levels.json`, `data/directory_context.json` | same paths | Optional | Student levels and the block reference text each level can use. |
| `vendor/line-following-strategy.md` | same path | Optional | Reference notes. The app does not read this file. |

Drag them in, replace matching files, and restart the app. On a Mac, copy the
files **into** the existing folders: Finder's "Replace" on a whole folder deletes
what was in it. Each computer still needs its own `.env`.

`to_provide/` is a plain local folder that git ignores. It does not update by
itself: copy changed files into it again.

Do not edit `vendor/r-block-directory.md` by hand. Admin changes to prompts are saved in `data/prompts.json`; your levels and directory-context edits stay in `data/levels.json` and `data/directory_context.json` on your machine.

## Hosting it locally

### Requirements

- Python 3.10+
- An [OpenRouter](https://openrouter.ai/) API key (`OPENROUTER_API_KEY`) and
  an internet connection. OpenRouter is the only AI backend.
- Skills are matched to a question by their **trigger words**, so give every
  skill some (Admin → skills). Only single words made of the letters a–z match.
- (Optional) an [ElevenLabs](https://elevenlabs.io/) API key for Voice
  replies.
- (Optional) [`cloudflared`](https://github.com/cloudflare/cloudflared) if
  you want a public URL reachable off your local network. The launcher also
  prints a QR code for that URL (Windows and macOS, nothing extra to install).

### Setup

```bash
git clone https://github.com/GenAIMakeEasy/eRobotclub-Coding-Buddy.git
cd eRobotclub-Coding-Buddy
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

You only need these steps for development: the double-click launchers under
"Run it" do the environment setup themselves. On Windows, type `python` instead
of `python3`.

Create a `.env` file in the repo root (never commit this file; it is already
in `.gitignore`):

Put comments on their **own line**. Text after a value on the same line becomes
part of the value (a password line would use your comment as the password).

```
OPENROUTER_API_KEY=
OPENROUTER_MODEL=openai/gpt-6-luna
# Tried in order if the model above fails (comma-separated)
OPENROUTER_FALLBACK_MODEL=deepseek/deepseek-v4.1-flash-1017,anthropic/claude-haiku-5.5
OPENROUTER_TIMEOUT_SECONDS=180
# Cut a slow attempt after this many seconds and retry once (0 = off)
ASK_ATTEMPT_TIMEOUT_SECONDS=60

# Optional, for Voice replies
ELEVENLABS_API_KEY=

# Needed to log in to /admin.html
ADMIN_PASSWORD=
# Students must enter this to use the app (empty = no password)
SITE_PASSWORD=

# How many AI requests can run at once
QUEUE_CONCURRENCY=5
```

### Run it

On **Windows and macOS**, install Python 3.10+, put the knowledge pack and
`.env` in place, then double-click:

| System | File |
|---|---|
| Windows | **`Start R Block Coding Buddy.bat`** |
| macOS | **`Start R Block Coding Buddy.command`** |

Both run `start.py`. It creates `.venv` and installs the dependencies the first
time, starts the app server on port `8420`, brings up a Cloudflare Quick Tunnel if
`cloudflared` is installed, and opens the app in your browser. Closing the
window stops the server and the tunnel.

Options: `python start.py --port 8500 --no-tunnel --no-browser`
(use `python3` on macOS).

- **macOS:** if double-clicking says the file is not executable, run
  `chmod +x "Start R Block Coding Buddy.command"` once. If macOS blocks it,
  right-click the file and choose Open.
- **Windows:** the first time, allow Python through the firewall on private
  networks, or other devices on the wifi cannot connect.
- Do not copy a `.venv` folder between computers; delete it and start again.

To run the server by hand instead, activate `.venv` and run:

```bash
python -m uvicorn app.api.main:app --host 0.0.0.0 --port 8420
```

Then open `http://localhost:8420` (students on the same wifi can use your
machine's LAN IP instead). Visit `http://localhost:8420/admin.html` for the
admin panel.

### Tests

```bash
pytest
```
