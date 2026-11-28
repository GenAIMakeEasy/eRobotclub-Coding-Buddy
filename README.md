# R Block Coding Buddy

A self-hosted AI helper for a robotics club, built for students writing
[ROBOTIS R+](https://www.robotis.com/) **R Block** visual-programming code for
Ollo robots. It runs on a single machine (a Mac mini in this deployment), and
is reachable both on the school wifi and, via a Cloudflare Tunnel, from
anywhere.

Students pick **Build** ("write me a program") or **Debug** ("mine doesn't
work"), describe what they need in plain English (optionally with a photo of
the course or their robot), and the assistant replies with real R Block
blocks — correct block names, correct nesting, correct wiring — plus a short
plain-English explanation.

## How it behaves

**Build mode** walks a student through a program in phases rather than
dumping the whole thing at once. A typical Build conversation looks like:

<table>
<tr>
<td width="50%">

<img src="docs/screenshots/01-entry.png" width="420" alt="Entry screen: Build vs Debug, Economy mode, Voice replies, language picker">

Student opens the app and picks **Build** or **Debug**, with Economy mode,
Voice replies, and a language switch (English / Bahasa Malaysia / 中文)
right there on the entry screen.

</td>
<td width="50%">

<img src="docs/screenshots/02-build-ask.png" width="420" alt="Build ask screen: describe the task, optionally attach a photo">

For Build, the student describes the task in plain English (here: a
line-tracing program that stops at the 5th junction), optionally attaching
a photo of the course or robot. Block names stay in English on purpose —
that's what R+ itself shows.

</td>
</tr>
<tr>
<td width="50%">

<img src="docs/screenshots/03-build-phase2-plan.png" width="420" alt="Build phase 2: earlier phase's variable blocks stay visible, new phase message is numbered">

The build proceeds phase by phase. Earlier phases' blocks (here, the
Phase 1 variables) stay visible as the conversation continues — nothing
gets overwritten. New instructions come back numbered and broken into
short lines, not a wall of text.

</td>
<td width="50%">

<img src="docs/screenshots/04-build-mainloop.png" width="420" alt="Build final phase: the main Forever loop with the sensor if/else-if decision chain">

The final phase assembles the main decision loop: a `Forever` block with
the sensor-reading `if` / `else if` chain that calls the movement
functions built in the previous phase.

</td>
</tr>
</table>

1. The student describes the task, e.g. *"Guide me on line tracing program,
   need stop and end program at junction count 5."*
2. The assistant asks any clarifying questions it needs, then starts
   building — e.g. Phase 1 sets up the variables (`IR_value`, `junction_count`),
   Phase 2 builds the individual movement functions (`forward`, `turn_left`,
   `turn_right`, ...), and the final phase assembles the main decision loop
   (the `Forever` block with the `if`/`else if` chain that reads sensors and
   calls those functions).
3. Every earlier phase's blocks stay visible as the conversation scrolls —
   nothing gets overwritten — so a student (or their coach) can always see
   the whole program built up so far, not just the latest step.
4. The student replies "I'm ready for the next phase" (or asks for changes)
   to move on.

**Debug mode** takes a description (and optionally a photo) of what's going
wrong, asks at most one clarifying question, then diagnoses the issue and
explains the fix.

Other behavior worth knowing:

- **Economy mode** answers instantly from a small pre-written skills library
  instead of waiting on the AI model — useful when many students are asking
  at once, or the AI backend is slow/unavailable. A student can still ask a
  follow-up to have the AI adjust the sample.
- **Voice replies** reads the assistant's questions/messages aloud (not the
  block names or code) using ElevenLabs text-to-speech, with a short spoken
  line kept separate from the fuller on-screen explanation.
- **Multi-language UI**: English, Bahasa Malaysia, and 中文. Block names
  always stay in English, matching what R+ actually shows on screen.
- **Answers are validated, not just generated**: every AI response is
  checked against the real R Block catalog and structural rules (block
  nesting, condition counts, etc.) before being shown, with automatic
  retries when the model returns something structurally broken.
- **A password-gated admin panel** (`/admin.html`) lets a coach switch the AI
  model, edit the system prompts, manage the skills library, and
  view recent error logs — all without touching code or restarting by hand.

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

What the app knows about R Block — the block catalogue, the prompt text, the
skill library and the student levels — is **not in the public code**. It is
shared privately as a *knowledge pack*: a folder named `to_provide/`. Without
the pack the app does not start (there is no block catalogue to check answers
against).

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

Create a `.env` file in the repo root (never commit this file — it's already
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
