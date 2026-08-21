# MiRTOS Switch Bench — web app

The interactive visualisation of a MiRTOS PendSV context switch on the NUCLEO-G474RE:
MCU memory map, both thread stacks word by word, the two TCBs, the CPU register file,
the ready-bitmap pick, and the `switch.S` listing — all driven by one 13-step transport.

Next.js 16 (App Router) + React 19, TypeScript, no UI framework and no runtime data:
the whole model lives in [`lib/data.ts`](lib/data.ts) and the page prerenders to static HTML.

## Run it locally

```bash
cd web
npm install
npm run dev        # http://localhost:3000
```

```bash
npm run build      # production build
npm start          # serve the production build
```

Keyboard: `←` / `→` step, `space` runs the whole switch.

## Deploy to Vercel

The app lives in `web/`, not at the repository root, so Vercel has to be told that.

**Option A — CLI, from this directory:**

```bash
cd web
npx vercel login     # interactive, once per machine
npx vercel           # preview deployment; accept the defaults
npx vercel --prod    # promote to production
```

Running the CLI from inside `web/` makes this directory the project root, so no extra
configuration is needed.

**Option B — GitHub import:** push the repo, then on vercel.com → *Add New… → Project* →
import `sabrybenamor/MiRTOS`, and in the configuration step set:

| Setting | Value |
|---|---|
| Framework preset | Next.js |
| **Root Directory** | `web` |
| Build command | `next build` (default) |
| Install command | `npm install` (default) |

Every push to `master` then redeploys production, and every branch gets a preview URL.

## Where the numbers come from

| Shown | Source |
|---|---|
| Region origins, lengths, `.stack` placement, `.noinit` | `board/g474/linker.ld` |
| Section addresses and sizes | `build/g474/mirtos-g474.map` |
| TCB layout, field offsets, state machine, `sp` at offset 0 | `docs/design.md` |
| ICSR bit 28 + DSB/ISB, BASEPRI, `EXC_RETURN 0xFFFFFFFD`, one switch path | `CLAUDE.md` rules 4, 8, 9, 10 |

Anything the UI marks **·plan** — the kernel objects and thread stacks inside `.bss`, and the
`PendSV_Handler` listing — is the Sprint 2/3 design rather than code that exists: `kernel/` and
`port/armv7em/switch.S` are still empty placeholders. Register values are representative of a
run, not captured from silicon.

The map file on disk predates `apps/ctor_probe`, so its `.bss` (4 B) and `.init_array` (0 B)
figures lag the 2036 / 4 / 4140 quoted in `CLAUDE.md`. Rebuild with `make TARGET=g474` and
update the `REGIONS` table in `lib/data.ts` to refresh them.

## Layout

```
web/
  app/
    layout.tsx      fonts, metadata, pre-paint theme stamp
    page.tsx        renders <SwitchBench/>
    globals.css     design tokens (light + dark) and every component style
    icon.svg        favicon
  components/
    SwitchBench.tsx transport, narration ribbon, page composition, keyboard
    MemoryMap.tsx   regions, to-scale bars, section lists
    Stacks.tsx      the two stack columns, PSP / tcb.sp carets, fabricated frame
    Panels.tsx      TCB pair, register file, scheduler pick, switch.S listing
    ThemeToggle.tsx auto / light / dark, persisted in localStorage
  lib/
    data.ts         memory map, stack word tables, registers, and the 13 steps
```

Adding a step means appending one entry to `STEPS` in `lib/data.ts`; nothing in the
components is indexed by step number.
