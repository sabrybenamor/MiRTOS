# MiRTOS design

> **Status — task 1.4 complete**, except for the three decisions in
> [§6](#6-open-decisions), which are ratified before `mirtos.h` (1.6) and `port.h` (1.7).

| Section | The question it settles |
|---|---|
| [1. Scope](#1-scope) | What v1 is, what it is not, and which limits are fixed |
| [2. The kernel↔port boundary](#2-the-kernelport-boundary) | Where a line of code goes, and why the seam is a function contract |
| [3. Thread control block](#3-the-thread-control-block) | What a thread is, byte for byte, and what may never move |
| [4. Static allocation](#4-static-allocation) | Who owns which bytes, and what stops a heap appearing |
| [5. Error policy](#5-error-policy) | What returns a code, what panics, and why never the reverse |
| [6. Open decisions](#6-open-decisions) | Three things `CLAUDE.md` calls settled that this document contests |

---

## 1. Scope

> **MiRTOS v1 is a preemptive, priority-based, statically-allocated RTOS kernel for
> ARMv7-M, running unmodified on a Cortex-M4 and a Cortex-M7.**

The deliverable is not API surface, it is **measured determinism on two silicon targets**.
Every feature below is either needed for that claim or is what makes the claim observable;
everything else is out, however cheap it would have been.

### 1.1 The test a feature has to pass

```mermaid
flowchart TD
    A{"Does it serve the v1 claim — deterministic<br/>preemption, measured, on two different cores?"}
    A -- no --> OUT["out of scope"]
    A -- yes --> B{"Can it be demonstrated on a board:<br/>a gate, or a row of the on-target menu?"}
    B -- no --> OUT
    B -- yes --> C{"Does it cost a non-negotiable rule —<br/>a heap, an #ifdef under kernel/,<br/>or a second switch path?"}
    C -- yes --> OUT2["out — the rule is worth more<br/>than the feature"]
    C -- no --> IN["in v1"]
```

The second question is the one that does the work. A feature nobody can point a logic
analyser at cannot be defended in a portfolio, and it cannot be regression-tested either.

### 1.2 In scope

Every row is delivered by a numbered task in `IMPLEMENTATION_PLAN.md` and proved by a gate
or a menu row. The exact API is enumerated once, in [5.4](#54-the-api-classified); scope
adds nothing to that list.

| Area | What v1 delivers | Tasks | Proved by |
|---|---|---|---|
| **Threads** | statically owned TCB + stack; 32 priorities, 0 = highest; exit through `thread_exit`, after which the TCB is parked, never reused | 3.1, 5.1 | menu: *thread exit* |
| **Scheduling** | preemptive and priority-based; O(1) pick from one bitmap word; **one** PendSV switch path; `yield()` rotates equal priority | 2.4, 2.5, 3.1 | **Gate A** (PendSV in GDB), **Gate B** (LA capture) |
| **Time** | 1 kHz SysTick, `sleep()` on an absolute deadline, wake list, preemption on wake | 3.3, 3.4 | 100 × 10 ms sleeps within ±1 tick |
| **Idle** | lowest-priority `WFI` thread; the reason the ready bitmap is never empty | 3.5 | debugger halts inside `WFI` |
| **Synchronisation** | counting semaphore; mutex with **one-level** priority inheritance, non-recursive; fixed-element copy queue — each with blocking, timed and non-blocking forms | 4.1–4.4 | **Gate C** (inversion pair), 1M messages in order |
| **ISR paths** | `*_from_isr` variants with deferred PendSV | 4.2, 4.4 | button ISR → thread, overnight |
| **Errors** | three status codes, always-on `MIRTOS_REQUIRE`/`MIRTOS_ASSERT`, panic prints over the polled UART and halts | 1.4, §5 | negative rows at the end of the menu |
| **Instrumentation** | RAM trace ring + `host/trace_dump.py`, DWT cycle counts, stack watermark | Sprint 2 on, 6.1, 6.3 | `docs/measurements.md` |
| **C++ layer** | `Thread<N>`, `ScopedLock`, `Queue<T,N>`; no exceptions, no RTTI, no heap | 5.1–5.3 | **Gate D**: identical C and C++ demos, `ScopedLock` disassembly |
| **Portability** | one kernel, two boards, zero kernel `#ifdef`s | 5.7, 6.5 | the M7 runs the same menu; `git log` shows no `#ifdef` under `kernel/` |
| **Verification** | host unit tests, CI on both targets, per-target measurements | 6.6, 6.7 | green badge; an H7-breaking commit goes red |

### 1.3 Out of scope — two kinds, and the difference matters

```
   deferred by design                         designed out
   ────────────────────                       ────────────
   the seam already exists; adding it         the absence is load-bearing; adding it
   later is new code in a known place         later invalidates something v1 relies on
```

**Deferred by design.** Task 6.10 spends the one optional stretch slot on exactly one of
the first four.

| Not in v1 | Why not now | What v1 does instead | What adding it takes |
|---|---|---|---|
| FPU context | rule 10 — soft-float is precisely what lets one `switch.S` serve M3/M4/M7 | `-mfloat-abi=soft`, `EXC_RETURN` always `0xFFFFFFFD` | `EXC_RETURN` bit 4 (FTYPE) is already named in `core_armv7m.h`; add the lazy-stacking path and a second `EXC_RETURN` value |
| Tickless idle | determinism first; a variable tick complicates every measurement in Sprint 6 | idle `WFI`s and wakes at 1 kHz | the wake list already holds absolute deadlines — add "time until the earliest" (the same computation as [decision 1](#6-open-decisions) option (c)) plus a reprogrammable tick |
| MPU stack guards / separation | a region reprogram on every switch fights rule 4's single lean switch | overflow is *detected* by the watermark, never prevented ([4.5](#45-sizing-the-things-that-cannot-grow)) | the MPU block is already in `core_armv7m.h`; one region per thread, reprogrammed in the switch |
| ARMv6-M / ARMv8-M ports | designed for, deliberately deferred — the M4/M7 pair already carries the portability claim | the port contract, and two real targets | a new `port/armv6m/` supplying the contract — plus one gap that is not closed yet, see [2.7](#27-where-the-boundary-is-not-yet-proven) |
| Transitive priority inheritance | an unbounded chain walk inside a critical section, against rule 9 | one level: a contended lock boosts the owner, release restores `base_prio` (4.3) | a depth-bounded chain walk; the owner field already exists |
| Software timers / callbacks | a callback context is a second scheduling model to specify and test | a thread that sleeps in a loop | a timer thread serviced from the same wake list |
| Thread delete / join / stack reuse | reuse means transferring ownership of storage the *application* owns | exit parks the TCB and stack forever ([3.8](#38-the-idle-thread-and-thread-exit)) | `T_EXITED` ([decision 2](#6-open-decisions)) plus a rule for who may reclaim the storage |
| Round-robin time slicing | the tick would gain a preemption it does not otherwise cause, and "deterministic" would mean something different for equal priorities | equal priority runs until it yields, sleeps or blocks | a per-thread slice counter and one compare in the tick — cheap, but a decision, not a default |

**Designed out.** Here the absence is doing work, and the cost column is not a size
estimate — it is what stops being true.

| Not in v1 | What its absence buys | What adding it would cost |
|---|---|---|
| heap / dynamic thread creation | every create function is **infallible**, so the API has no out-of-memory error path at all ([4.6](#46-what-this-buys-the-error-policy)) | fallible construction returns: create functions grow a status, C++ constructors need somewhere to put a failure without exceptions, and the link-time checks of rule 5 come out |
| C++ exceptions / RTTI | `ScopedLock`'s constructor cannot fail, which is what makes RAII honest here ([5.7](#57-what-this-policy-deliberately-does-not-do)) | unwind tables, `__cxa_throw`, and a failure channel the C API does not have |
| SMP | one `current`, and BASEPRI critical sections that assume a single core | a different kernel |
| `errno` / last-error globals | the return value is the only channel, so every path is ISR-safe by construction ([5.2](#52-status-codes)) | per-thread storage and a reentrancy story |
| `NDEBUG` / a release build | one program, one behaviour ([5.5](#55-mirtos_require-and-mirtos_assert)) | release becomes a different program from the one that was tested |
| a fault-analyzer framework — reset-surviving record, CRC'd `.noinit`, boot reporter | panic halts, so a debugger finds the machine exactly as the bug left it ([5.6](#56-what-mirtos_panic-may-and-may-not-do)) | it belongs to the previous project and is **not** being re-added; the 256 B of `.noinit` stays reserved and unused ([4.1](#41-who-owns-what)) |
| DMA / cache coherency management | H7 numbers are taken caches-off and stated as such | maintenance at every buffer handoff — a driver concern, not a kernel one |

"Out of scope" means undesigned and untested, not impossible. What it must never mean is
*quietly half-present*: no stub that returns success, no config macro that switches on an
untested path.

### 1.4 Limits that are in v1, and fixed

These are not omissions, they are the contract — and where one is enforced at all, the
enforcement is a panic, never a clamp
([5.7](#57-what-this-policy-deliberately-does-not-do)).

| Limit | Value | Fixed by | If you exceed it |
|---|---|---|---|
| priorities | 0..31, 0 highest | one `uint32_t` bitmap, `31 - __CLZ` | `prio >= 32` panics |
| longest delay | `MIRTOS_MAX_DELAY` = 2^31−1 ticks ≈ **24.8 days** at 1 kHz | the signed-difference deadline compare ([3.5](#35-alignment)) | panics — it would compare as already expired |
| tick rate | 1 kHz | `port_tick_config(hz)`, clocked by the board | sleep resolution is ±1 tick, and every measurement states it |
| queue depth and element size | fixed at `queue_init` | statically owned storage | `send` blocks, times out, or returns `WOULD_BLOCK` |
| mutex recursion | none | no owner-recursion count | relocking your own mutex panics |
| wait objects per thread | exactly one | a single `next` link, plus the wake list ([decision 1](#6-open-decisions)) | there is no wait-for-multiple-objects |
| thread count | unbounded by the kernel | intrusive lists — no table, no `MAX_THREADS` | bounded only by the RAM the application declares |

---

## 2. The kernel↔port boundary

### 2.1 What the boundary is for

Rule 2 states it: **a target-specific failure is fixed in `port/` or `board/<target>/`,
never with an `#ifdef` under `kernel/`.** That is not tidiness — it is the deliverable. Task
6.5's acceptance criterion is literally that the M7 runs the identical on-target menu and
`git log` shows zero `#ifdef`s added under `kernel/`, and the plan names resisting that
`#ifdef` as the hardest discipline in the project.

So the boundary has to be drawn before any kernel code exists (task 1.7, before 2.x), which
is why it is in this document and not in a later retrospective.

### 2.2 Four layers, and which way they may look

```
   apps/          demo_c.c · demo_cpp.cpp · tests_on_target.c · the strong mirtos_panic()
     │            sees everything — the only layer allowed to see both a panic and a UART
     ▼
   cpp/           mirtos.hpp — Thread<N>, ScopedLock, Queue<T,N>
     │            sees kernel/mirtos.h.   C++ wraps C, never the reverse (rule 6)
     ▼
   kernel/        sched.c · sync.c · time.c · trace.c · kernel.c — pure C, policy only
     │            sees port/port.h. NOTHING else: not core_armv7m.h, not board.h
     ▼
   ═══════════════ the contract ═══════════════════════════════════════════════
   port/port.h    seven prototypes and one macro today, nine after decision 3 —
                  the only silicon the kernel is allowed to name
     │
     ├── port/armv7em/     switch.S · port.c · core_armv7m.h
     │                     DDI 0403 content: SCB, SysTick, MPU, barriers, EXC_RETURN.
     │                     One copy for every ARMv7-M core.
     │
     └── board/<target>/   startup.s · linker.ld · board.{c,h} · uart.{c,h}
                           SoC registers only: RCC, GPIO, LPUART, the clock tree,
                           and PORT_NVIC_PRIO_BITS
```

The strict, one-way rule is the double line: **`kernel/` may cross it only through
`port.h`.** Below the line, `port/armv7em/` and `board/<target>/` deliberately see each
other — `board.c` includes `core_armv7m.h` for SCB and SysTick, and the port takes
`PORT_NVIC_PRIO_BITS` from `board.h` (4 on both ST parts, and *not* universal: rule 7 exists
because other vendors implement 3). That mutual visibility is safe because both packages are
replaced together when the target changes. What must never be mutual is `kernel/` and
anything below `port.h`.

`board/g474/board.h` already carries the rule in its own header comment — *"may only be
included from `board/`, `port/` and `apps/`, NEVER from `kernel/`"* — which is the right
place for it: the trap is documented where someone would trip it.

### 2.3 Where does a given register go?

```mermaid
flowchart TD
    A{"Is it defined by DDI 0403,<br/>the ARMv7-M architecture manual?"}
    A -- no --> B{"Is it in the SoC reference manual —<br/>RM0440 for G4, RM0468 for H7?"}
    B -- yes --> BOARD["board/&lt;target&gt;/"]
    B -- no --> KERNEL["kernel/ — it is policy, not silicon"]
    A -- yes --> C{"Present AND identical on every core<br/>this project ships — M4 and M7?"}
    C -- yes --> PORT["port/armv7em/core_armv7m.h"]
    C -- no --> BOARD
```

Question 3 is the one that surprises people. `DISDEFWBUF` is architectural — DDI 0403
defines ACTLR — but the bit is Cortex-M4 only, so it lives in `board/g474/board.h`. **The
split is not "architecture versus vendor", it is "true on every core we ship, or not".**

What that header holds today, and what still has to arrive:

| In `core_armv7m.h` | Status |
|---|---|
| SCB `AIRCR`, `VTOR`, `SHCSR`, `CCR`; fault status `CFSR`/`HFSR`/`MMFAR`/`BFAR` | there since 1.1 |
| `DSB()` / `ISB()`, the `EXC_RETURN` bit meanings | there since 1.1 |
| the SysTick block, `SHPR3` | there since 1.1; used by 3.2 and 3.3 |
| the MPU block | there since 1.1; unused in v1 ([1.3](#13-out-of-scope--two-kinds-and-the-difference-matters)) |
| `ICSR` — bit 28, with both barriers (rule 8) | **not yet** — arrives with 2.5 |
| `CONTROL`, and the PSP/MSP handling around it | **not yet** — 2.3 |
| `BASEPRI` (rule 9 critical sections) | **not yet** — 2.x/4.x |
| `DWT` `CYCCNT`, and `LAR` for the M7 | **not yet** — 6.1 |
| `DHCSR.C_DEBUGEN` (the panic halt) | **not yet** — [decision 3](#6-open-decisions) |

### 2.4 Why the seam is a function contract

| Alternative | Why not |
|---|---|
| `kernel/` includes `core_armv7m.h` directly | fastest and zero indirection — but then the kernel names ARM registers, and rule 2 becomes unenforceable, because the violation *compiles*. There is nowhere for an ARMv6-M or host build to go |
| `#ifdef` per core inside `kernel/` | exactly what rule 2 forbids. Every new core edits every kernel file, and the M7 bring-up in 6.5 would be a diff across `kernel/` — the precise failure this project exists to avoid |
| weak symbols overridden per port | links, but the contract becomes implicit: a missing override is a silent no-op at runtime instead of an error at link time |
| **prototypes in `port.h`, one implementation per port** ✅ | a missing function is a **link error**; the kernel names no register; and the same prototypes can be satisfied by host stubs |

That last clause is the second thing the seam buys, and it is easy to miss: because kernel
logic reaches silicon only through `port.h`, the ready-bitmap picker, the queue arithmetic
and the waitlist ordering compile and run **natively on the host** (`test/`, run in CI by
6.7). The seam that makes the M7 port cheap is the same seam that makes the kernel testable
without a board. Those test files are empty today; the host stub port is written with them.

### 2.5 What each contract function hides

| Function | The silicon fact it keeps out of `kernel/` | If the kernel did it inline |
|---|---|---|
| `port_stack_init` | the exception frame: 8 hardware words, 8 software words, the xPSR Thumb bit, `r0` as the AAPCS argument | the kernel would encode ARMv7-M's frame. An ARMv6-M port stacks the same 8 words but cannot `stmdb` `r8-r11` directly — a different fabricate, and a kernel `#ifdef` |
| `port_start_first_thread` | SVC, `CONTROL.SPSEL`, the MSP→PSP handover, `EXC_RETURN = 0xFFFFFFFD` | `mirtos_start()` would contain inline assembly |
| `port_pend_switch` | `ICSR` bit 28, then **DSB and ISB, always both** (rule 8) | the M7-only hazard rule 8 exists for becomes a kernel bug that reproduces on one target |
| `port_enter_critical` / `port_exit_critical` | BASEPRI, nestable, returning the previous value — and the `"memory"` clobber | the kernel would name a register ARMv6-M does not have; and without the clobber, the non-`volatile` TCB fields of invariant 9 stop being safe ([3.7](#37-invariants)) |
| `port_tick_config(hz)` | SysTick versus a board timer, and where the clock comes from | the kernel would need the board's clock frequency — a `board.h` value, one layer too deep |
| `port_cycles()` | DWT `CYCCNT`, and the M7's `LAR = 0xC5ACCE55` unlock | the measurement harness would be M7-aware from inside the kernel |
| `PORT_NVIC_PRIO_BITS` | how many priority bits the SoC implements — 4 here, not universal | a literal `<< 4`, which rule 7 makes a review failure |
| `port_in_isr()` *(pending)* | `IPSR != 0` | the ISR checks in [5.4](#54-the-api-classified) could not be written at all |
| `port_halt()` *(pending)* | `BKPT #0` versus a spin, decided by `DHCSR.C_DEBUGEN` | the panic path would have nowhere to end ([5.6](#56-what-mirtos_panic-may-and-may-not-do)) |

The last two are [decision 3](#6-open-decisions), and they are the reason it exists: both are
needed by the error policy, both are DDI 0403 facts the kernel may not reach for directly,
and the recommendation is to freeze at nine rather than seven **now**, while there is still
no kernel code for the change to break.

### 2.6 What is deliberately *not* in the contract

| Absent | Why |
|---|---|
| `port_disable_irq` / `port_enable_irq` (PRIMASK) | rule 9: critical sections are BASEPRI and nestable. The one PRIMASK use is *inside* `port_halt`, where it is the end of the program rather than a critical section |
| an FPU save/restore hook | rule 10 — and a hook implies a second switch path, against rule 4 |
| `port_yield` | rule 4: yield pends PendSV like everything else. One switch path means one function to pend it |
| a console, `port_putchar`, any formatting | the kernel prints nothing. The panic *message* is `apps/`'s job, because only `apps/` may see both a panic and a UART ([5.6](#56-what-mirtos_panic-may-and-may-not-do)) |
| MPU or cache maintenance | out of scope ([1.3](#13-out-of-scope--two-kinds-and-the-difference-matters)) — and adding a hook now would be the stub that quietly returns success |
| allocation of any kind | rule 5. There is no `port_alloc` for a port to be tempted by |
| a `port_clz` | the pick uses `__builtin_clz` today. This is the one honest gap — see next |

### 2.7 Where the boundary is not yet proven

Three gaps, stated here rather than discovered in Sprint 6.

**1. The include path is flat, so the compiler enforces nothing.** The Makefile passes
`-Ikernel -Iport -Iport/armv7em -I$(BOARD) -Icpp` to *every* translation unit, so
`kernel/sched.c` can `#include "board.h"` and it will compile, link and run. Today the
boundary is carried by `board.h`'s header comment, by review, and by the CI grep in 6.7 —
and that grep, as specified, looks for **vendor headers** (rule 1). The complementary check
is the one that catches the tempting mistake: that the only project header anything under
`kernel/` includes is `port.h`. Both are one grep each, and 6.7 should carry both.

Stronger, and free: compile kernel objects with their own include path (`-Ikernel -Iport`),
which turns a layer violation into a compile error instead of a review finding. It costs a
second pattern rule in the Makefile. Not done today — worth settling with 1.7.

**2. The O(1) pick assumes a CLZ instruction.** `31 - __CLZ(ready_bitmap)` is one
instruction on ARMv7-M. ARMv6-M has no CLZ, so `__builtin_clz` becomes a call to `__clzsi2`
in libgcc — and `linker.ld`'s `/DISCARD/` lists `libgcc.a`. A future `port/armv6m/`
therefore meets two problems at once: a helper that must come from somewhere, and a discard
rule that drops it. The fix is a port-supplied pick, or a software CLZ under `kernel/`
selected through the contract rather than by an `#ifdef` — decided when that port is
written. **It is the one place where "a new port touches zero files under `kernel/`" is
still a claim rather than a demonstrated fact,** and the honest version of the portability
statement says so.

(Related, and already handled: `__builtin_clz(0)` is undefined. Invariant 8 — the idle
thread keeps the bitmap non-zero — is what makes the pick total, [3.7](#37-invariants).)

**3. The board still owns the tick.** `board/g474/board.c` owns `SysTick_Handler`,
`millis()` and `delay_ms()`, the standalone 1 kHz base inherited with the platform port.
Until Sprint 3 moves it behind `port_tick_config()` and the handler becomes the kernel's,
the time half of this seam exists on paper only.

### 2.8 What a new port costs

| Must supply | Where | Notes |
|---|---|---|
| every contract function — seven today, nine after [decision 3](#6-open-decisions) | `port/<arch>/port.c`, `switch.S` | a missing one is a link error, not a runtime surprise |
| `PORT_NVIC_PRIO_BITS`, the clock, `startup.s`, `linker.ld`, a polled console | `board/<target>/` | the console because `mirtos_panic` must be able to print with everything masked |
| the strong `mirtos_panic` | `apps/` | one per application, not one per port |
| **zero files under `kernel/`** | — | the acceptance criterion of 6.5 |

That is what the H723 bring-up (5.7) and the H723 menu run (6.5) are really testing: same
kernel sources, a different board package, and every row of the menu passing unmodified.
Two targets is the smallest number that can prove it, which is why there are two.

---

## 3. The thread control block

`tcb_t` is the whole of the kernel's per-thread state. No side table, no handle
registry, no allocation. **The application owns the storage, the kernel owns the
contents, and nobody ever copies a TCB** — `tcb_t *` is the only currency. That is what
makes rule 5 cheap rather than restrictive: `thread_create()` fills in a struct the
caller already owns.

Three consumers, one layout, and only one of them is checked by a compiler:

| Consumer | Touches |
|---|---|
| C kernel — `sched.c`, `sync.c`, `time.c` | every field |
| `port/armv7em/switch.S` | **one word, at offset 0** |
| C++ layer — `cpp/mirtos.hpp` | embeds a TCB as `Thread<N>`'s first member |

### 3.1 Field layout

```c
typedef enum { T_READY, T_RUNNING, T_SLEEPING, T_BLOCKED } thread_state_t;

typedef struct tcb {                /* off  size                                  */
    uint32_t       *sp;             /*   0     4  saved PSP — MUST stay field 0    */
    thread_state_t  state;          /*   4     1  schedulability, not "on CPU"     */
    uint8_t         prio;           /*   5     1  0 = highest; PI may lower it     */
    uint8_t         base_prio;      /*   6     1  priority-inheritance restore     */
                                    /*   7     1  padding — free, see 3.2          */
    uint32_t        wake_tick;      /*   8     4  absolute deadline                */
    struct tcb     *next;           /*  12     4  ready-list / wait-list link      */
    uint32_t       *stack_base;     /*  16     4  lowest word of the stack         */
    uint32_t        stack_words;    /*  20     4  its length                       */
    const char     *name;           /*  24     4  points into flash, not copied    */
} tcb_t;                            /* sizeof 28, _Alignof 4                       */
```

```
  0         4   5   6   7    8        12       16         20         24        28
  ├─────────┼───┼───┼───┼────┼────────┼────────┼──────────┼──────────┼─────────┤
  │   sp    │st │pri│bp │pad │ wake_  │  next  │  stack_  │  stack_  │  name   │
  │  4 B    │ 1 │ 1 │ 1 │ 1  │ tick   │        │   base   │   words  │         │
  └─────────┴───┴───┴───┴────┴────────┴────────┴──────────┴──────────┴─────────┘
    ▲                    ▲
    │                    └─ one free byte the layout already pays for: a flags
    └─ the only word         byte (timed-out marker, trace id) goes here at
       switch.S touches      zero cost
```

Offsets, `sizeof` and `_Alignof` are **measured** with the project toolchain (Arm GNU
15.3.Rel1, `-mcpu=cortex-m4 -mthumb -mfloat-abi=soft`), not inferred, and `gcc -std=c11`
and `g++ -std=c++17` produce them identically — which rule 6 requires, since `mirtos.h`
is compiled by both.

| Field | Written by | When |
|---|---|---|
| `sp` | `port_stack_init`, then `switch.S` | at create, then every switch |
| `state` | `sched.c`, `sync.c`, `time.c`, PendSV | every transition in [3.6](#36-thread-states) |
| `prio` | `thread_create`, `sync.c` | at create; on PI boost and restore |
| `base_prio` | `thread_create` | at create only; PI restores *from* it |
| `wake_tick` | `time.c`, `sync.c` | on `sleep()` and on a timed block |
| `next` | `sched.c`, `sync.c` | every list insertion and removal |
| `stack_base`, `stack_words`, `name` | `thread_create` | at create; immutable after |

### 3.2 `state` is one byte — a toolchain default, not a choice

`arm-none-eabi` defaults to `-fshort-enums` (the ARM EABI variable-size enum rule), so
`thread_state_t` is one byte and `sizeof(tcb_t)` is 28. Compile **one** translation unit
with `-fno-short-enums` and every field after `state` shifts:

| | `sp` | `state` | `prio` | `base_prio` | `wake_tick` | `next` | `stack_base` | `stack_words` | `name` | `sizeof` |
|---|---|---|---|---|---|---|---|---|---|---|
| default | 0 | 4 | 5 | 6 | 8 | 12 | 16 | 20 | 24 | **28** |
| `-fno-short-enums` | 0 | 4 | **8** | **9** | **12** | **16** | **20** | **24** | **28** | **32** |

`sp` survives at offset 0 — exactly why it is there. Nothing else does. GCC records the
choice as `Tag_ABI_enum_size` and `ld` notices the mismatch:

```
warning: e_int.o uses 32-bit enums yet the output is to use variable-size enums;
         use of enum values across objects may fail
```

It is a **warning**. The link succeeds and the firmware runs until one module reads
another module's `prio` out of the byte holding `base_prio`. That is why the tripwire
lives in the header, not the Makefile: the in-tree build fixes the flag for everything it
compiles, but `mirtos.h` is public and the application's build system sets its own flags.

Adding a *fifth* enumerator to `thread_state_t` is free — one byte, four values today.

### 3.3 Tripwires

In `kernel/mirtos.h`, next to the struct. `static_assert` (the C11 `<assert.h>` macro,
the C++17 keyword), not `_Static_assert`, so the header stays dual-language:

```c
#include <assert.h>
#include <stddef.h>

static_assert(offsetof(tcb_t, sp) == 0,
              "switch.S loads the saved PSP from *tcb with no displacement");
static_assert(sizeof(thread_state_t) == 1,
              "expected the ARM EABI packed-enum default; -fno-short-enums "
              "shifts every field after state");
static_assert(sizeof(tcb_t) == 28,
              "TCB layout changed — check switch.S and the C++ Thread<N> "
              "before updating this number");
static_assert(_Alignof(tcb_t) == 4,
              "switch.S uses a word ldr/str on the TCB");
```

The hardcoded `28` is not documentation, it is a trap: it fires the moment anyone
reorders, inserts or repacks a field, and updating it should feel like a decision.

### 3.4 `sp` at offset zero

GNU `as` has no idea what a C struct is, so the offset has to reach the assembler somehow:

| Option | Cost |
|---|---|
| (1) hand-maintained `.equ TCB_SP_OFFSET, 0` | one number in two files, kept in sync by discipline |
| (2) generated offsets, Linux `asm-offsets.c` style | correct, but a build-system dependency for a problem this kernel has once |
| **(3) put the field at offset 0** ✅ | no number at all — nothing to desynchronise |

v1 takes (3). Both accesses have zero displacement:

```arm
    str     r0, [r2]        @ r2 = &outgoing tcb -> save PSP into field 0
    ldr     r0, [r3]        @ r3 = &incoming tcb -> load its saved PSP
```

**Breaking this fails silently.** Move `state` to the front and `switch.S` loads the state
byte plus three neighbours and treats the result as a stack pointer. Nothing rejects it:
the C compiler never sees the assembly, the assembler never sees the struct, the linker
resolves the symbol happily. Best case, an immediate HardFault on a wild PSP. Worst case, a
value plausible enough to store eight registers through, surfacing several switches later
somewhere else entirely. Hence rule 3's "say so in both files" — and the `offsetof`
assertion, which is the only part that *enforces*.

Two consequences:

- **The asm needs exactly two facts:** the address of `current`, and that word 0 of what it
  points at is the saved PSP. Keeping the coupling to those two is what lets one switch
  serve M3, M4 and M7.
- **`tcb_t` must be `Thread<N>`'s first member** (task 5.1). A standard-layout class whose
  first member is a `tcb_t` converts to `tcb_t *` for free and correctly, so the offset-0
  reasoning survives into C++ instead of being re-litigated there.

### 3.5 Alignment

**The TCB is 4-byte aligned and asks for no more.** `switch.S` uses a word `ldr`/`str` on
field 0, which needs 4; the type itself supplies it, so no attribute can be forgotten.

There is no 64-bit field. `wake_tick` stays 32-bit — a `uint64_t` would raise
`_Alignof(tcb_t)` to 8, add padding, and buy nothing, *provided* deadline comparisons
survive rollover:

```c
if ((int32_t)(now - t->wake_tick) >= 0) { /* expired */ }   /* correct across wrap */
if (now >= t->wake_tick)                { /* WRONG   */ }   /* breaks at 49.7 days */
```

The signed-difference form is correct across the 32-bit wrap (49.7 days at 1 kHz) for any
deadline under 2^31 ticks — **24.8 days**. That bound is the real contract on the field:
`sleep()` rejects anything larger rather than wrapping into the past (`MIRTOS_MAX_DELAY`,
[5.3](#53-timeouts)).

**Thread stacks are 8-byte aligned**, for three independent reasons — any one sufficient:

1. **AAPCS.** SP must be 8-aligned at every public interface; compiled code may emit
   SP-relative `LDRD`/`STRD`.
2. **Exception entry.** With `CCR.STKALIGN` set — reset state on M4 and M7, RAO/WI in
   ARMv7-M r2 — the hardware force-aligns before stacking, inserts a pad word, records it
   in bit 9 of the *stacked* xPSR, and undoes it on return. An already-8-aligned frame
   never triggers it, so the frame `port_stack_init` builds is bit-for-bit the frame the
   hardware unstacks. Task 2.2's hex-dump check depends on that.
3. **It propagates.** The initial frame is 16 words = 64 bytes, a multiple of 8. An
   8-aligned top yields an 8-aligned saved `sp`, and every switch preserves it for free.

```
   high address
   ─────────────────────────► stack_base + stack_words, 8-byte aligned
     xPSR = 0x01000000   ┐
     PC   = entry        │
     LR   = thread_exit  │  8 words — hardware-unstacked on exception return
     r12, r3, r2, r1     │
     r0   = arg          ┘
     r11 … r4  (fill)    ┐  8 words — restored by switch.S
                         ┘
   saved sp ────────────────► points at the r4 slot
   ─────────────────────────► stack_base
   low address                             16 words = 64 B = a multiple of 8 ✔
```

So callers must supply `stack_base` 8-byte aligned **and** `stack_words` even:

```c
static uint32_t worker_stack[256] __attribute__((aligned(8)));   /* C             */
alignas(8) uint32_t stack_[StackWords];                          /* C++, task 5.1 */
```

`port_stack_init` rounds the top down and asserts rather than trusting the caller — a
misaligned stack faults inside the thread's code, never at the declaration that caused it.
(Under the error policy the assert *is* the mechanism; see
[5.9](#59-one-refinement-to-alignment).)

**`sp` is only meaningful while the thread is not running.** For `current` the live pointer
is in PSP and the TCB copy is stale until PendSV saves it. Anything that inspects `sp` —
watermark reporter, debug dump — must special-case `current`.

**Stack overflow is detected, not prevented, in v1.** Per-thread MPU guards would mean
reprogramming a region on every switch, and MPU separation is out of scope. What v1 has:
the create-time fill pattern and its high-water mark (task 6.3), plus optionally a
`stack_base <= sp` check in the scheduler's C code. Not in `switch.S` — rule 4 keeps one
switch path and it stays lean.

### 3.6 Thread states

`state` describes **schedulability**, not "executing right now". The thread that owns the
CPU is whichever one `current` points at.

```mermaid
stateDiagram-v2
    [*] --> T_READY : thread_create()
    T_READY --> T_RUNNING : scheduler picks it (PendSV / SVC)
    T_RUNNING --> T_READY : yield(), or preempted
    T_RUNNING --> T_SLEEPING : sleep(n)
    T_SLEEPING --> T_READY : tick reaches wake_tick
    T_RUNNING --> T_BLOCKED : take / lock / send / receive blocks
    T_BLOCKED --> T_READY : signalled, or timeout expires
    T_RUNNING --> [*] : thread function returns (thread_exit)
```

The table is normative. "Actor" is the context performing the transition, which is also the
context that must hold the critical section.

| From → To | Trigger | Actor | List operations |
|---|---|---|---|
| — → `T_READY` | `thread_create()` | thread, critical | fabricate stack; append to `ready[prio]`; set bit |
| `T_READY` → `T_RUNNING` | scheduler selects it | PendSV / SVC at first start | none — stays at the head of `ready[prio]` |
| `T_RUNNING` → `T_READY` | `yield()` | thread, critical | rotate to tail of `ready[prio]`; pend PendSV |
| `T_RUNNING` → `T_READY` | preempted by a higher-priority thread | PendSV | none — already at the head |
| `T_RUNNING` → `T_SLEEPING` | `sleep(n)` | thread, critical | unlink from `ready[prio]`, clear bit if emptied; `wake_tick = now + n`; insert into wake list; pend PendSV |
| `T_SLEEPING` → `T_READY` | tick reaches `wake_tick` | SysTick | remove from wake list; append to `ready[prio]`; set bit; pend PendSV if it outranks `current` |
| `T_RUNNING` → `T_BLOCKED` | `sem_take` on 0, contended `mutex_lock`, `queue_send` full, `queue_receive` empty | thread, critical | unlink from `ready[prio]`, clear bit if emptied; insert priority-ordered into the object's waitlist; **if timed, also onto the wake list**; pend PendSV |
| `T_BLOCKED` → `T_READY` | signalled, and highest-priority waiter | thread or ISR, critical | pop from waitlist; remove from wake list if present; append to `ready[prio]`; set bit; pend PendSV if it outranks `current` |
| `T_BLOCKED` → `T_READY` | timeout expires first | SysTick | remove from **both** lists; the blocking call returns `MIRTOS_TIMEOUT` |
| `T_RUNNING` → terminal | function returns into the fabricated `LR = thread_exit` | thread, critical | unlink from `ready[prio]`, clear bit if emptied; link nowhere; pend PendSV; never scheduled again |

**PendSV performs no list surgery.** It saves `r4-r11` and `sp`, sets the outgoing thread
`T_READY` if it was still `T_RUNNING`, marks the incoming one `T_RUNNING`, restores. Every
insertion and removal happens in the code that *pends* it, before the pend — which is what
keeps rule 4 honest: one switch path, and a short one, because all the policy already ran.

**There is a window where `current->state != T_RUNNING`:**

```
   ┌── port_enter_critical (BASEPRI raised) ─────────────────────┐
   │   state = T_BLOCKED    list surgery    pend PendSV          │
   └─────────────────────────────────────────────────────────────┘
                                    │ port_exit_critical lowers BASEPRI
     still executing, state != T_RUNNING  ──►  PendSV fires, switch happens
     ▲
     └─ an interrupt taken here observes it.
        ISR code must never assume current->state == T_RUNNING.
```

### 3.7 Invariants

1. `offsetof(tcb_t, sp) == 0`.
2. After `mirtos_start()`, `current` always points at a valid TCB.
3. `state == T_READY` ⟺ linked into `ready[prio]` ⟺ bit `prio` set in `ready_bitmap`.
4. `state == T_SLEEPING` ⟺ on the wake list with a valid `wake_tick`, and on no ready list
   and no waitlist.
5. `state == T_BLOCKED` ⟺ on exactly one object's waitlist — plus the wake list if timed —
   or, for an exited thread, on no list at all.
6. `prio <= base_prio` always. PI only raises priority (lowers the number); equal unless the
   thread holds a contended mutex. A boost while `T_READY` must unlink and reinsert, because
   invariant 3 is stated in terms of `prio`.
7. `stack_base <= sp < stack_base + stack_words`, for every thread except `current`.
8. `ready_bitmap != 0`, guaranteed by the idle thread — so the O(1) pick has no empty case.
9. Any change to the (`state`, list membership) **pair** happens inside
   `port_enter_critical` / `port_exit_critical`, or in a handler no other kernel mutator can
   preempt.

Invariant 9 is why **no TCB field is `volatile`**. `volatile` would pessimise every kernel
access and still not help: `state` is one byte, so a single write is already atomic on
ARMv7-M — but atomicity of one field was never the problem. `state` and list membership must
change *together*, and only a critical section does that. What makes non-volatile fields safe
across the boundary is the `"memory"` clobber in `port_enter_critical`/`port_exit_critical` —
a requirement on the port contract, not an implementation detail of the M4 port.

### 3.8 The idle thread, and thread exit

**Idle** — created by kernel init at the lowest priority; the reason invariant 8 holds. It
never sleeps and never blocks, so it is always `T_READY` or `T_RUNNING`. Body is a `WFI`
loop. Its stack still needs one exception frame plus whatever a fault handler pushes on top:
the smallest stack in the system, not a free one.

**Exit** — the fabricated frame puts `thread_exit` in `LR`, so a returning thread function
lands there rather than off the end of the world. `thread_exit` unlinks from its ready list,
clears the bit if that emptied it, links nowhere, pends PendSV. Being on no list, nothing can
make it ready again; its TCB and stack are static and simply stay parked. No join, no
deletion, no reuse in v1.

With four states an exited thread must be recorded as `T_BLOCKED` — blocked on nothing,
forever. Functionally correct, but it conflates "waiting for something" with "will never run
again", and every report and debugger view mislabels it. See
[open decision 2](#decision-2--there-is-no-state-for-exited).

---

## 4. Static allocation

Rule 5, stated precisely: **every byte of state the kernel reads or writes has a name and an
address decided at link time, and the only thing that moves at runtime is a stack pointer.**
No allocator ⇒ no allocation failure, no fragmentation, no worst-case allocator latency, and
— the part that matters most below — **no creation function that can fail**.

### 4.1 Who owns what

| Object | Owner | Lands in | Sized by |
|---|---|---|---|
| `tcb_t`, one per thread | application | `.bss` | one per thread |
| thread stack | application | `.bss`, `aligned(8)` | measured, [4.5](#45-sizing-the-things-that-cannot-grow) |
| idle TCB + idle stack | kernel | `.bss` | `MIRTOS_IDLE_STACK_WORDS` |
| `ready[32]`, `ready_bitmap`, `current`, tick, wake-list head | kernel | `.bss` | **nothing — constant** |
| `sem_t`, `mutex_t`, `queue_t` | application | `.bss` | one per object |
| queue element storage | application | `.bss`, handed to `queue_init` | `count * elem_size` |
| trace ring (Sprint 2) | kernel | `.bss` | `MIRTOS_TRACE_ENTRIES`, compile-time |
| ISR stack | linker | `.stack`, 4 K at `_stack_floor` | worst-case handler nesting |

**The kernel's own RAM does not grow with thread count.** Every list is intrusive — `next`
lives in the TCB — so there is no `MAX_THREADS` array, no handle table, no free list:

```
   kernel scheduler footprint          application footprint
   ┌───────────────────────────┐       ┌────────────────────────────────┐
   │ ready[32]      128 B      │       │ per thread:  tcb_t   28 B      │
   │ ready_bitmap     4 B      │       │            + stack   N words   │
   │ current          4 B      │  ×1   │ per sem / mutex / queue: 1 obj │  ×n
   │ tick             4 B      │       └────────────────────────────────┘
   │ wake-list head   4 B      │
   │ ≈ 144 B, constant         │       3 threads or 30 — the left box
   └───────────────────────────┘       does not change size.
```

144 B is a design budget, not a measurement; the measured figure is read off the Sprint 3 map
into `docs/measurements.md`. There is no `MIRTOS_MAX_THREADS` to configure — a consequence of
the data model, not a feature. The two numbers fixed at compile time are the priority count
(32, because the pick is `31 - __CLZ` on one `uint32_t`) and each queue's depth.

`board/g474/linker.ld` also reserves 256 B of `.noinit` at the top of SRAM2 for a
reset-surviving record. **Nothing in MiRTOS uses it** — it arrived with the ported platform
base, and the panic path halts rather than resetting. Left in place deliberately: it costs no
image bytes, it is `NOLOAD` and outside `_sbss.._ebss`, and a later decision (a
reset-on-panic product build, a trace snapshot) is the sort of thing that would want it back.

### 4.2 The lifetime rule

**Anything registered with the kernel must outlive the kernel — i.e. have static storage
duration.** A `tcb_t` in an automatic frame is a dangling pointer the moment its function
returns, and the kernel keeps scheduling it: the ready list still links it, the bit is still
set, and `switch.S` restores a stack pointer out of reclaimed memory.

```c
void spawn_worker(void)            /* WRONG — both objects die on return */
{
    tcb_t    t;
    uint32_t stack[256];
    thread_create(&t, worker, 0, 3, stack, 256, "worker");
}
```

Nothing in C catches this. Three defences, strongest first:

| Defence | Strength |
|---|---|
| **The C++ layer.** `mirtos::Thread<256>` puts TCB and stack in one object, so the natural spelling is namespace-scope or `static`, and the code above becomes an obviously-local variable | the strongest argument for the C++ layer that isn't about syntax |
| **Review.** "Is every TCB, stack and sync object at namespace scope or `static`?" | a checklist line, not a judgement call |
| **A create-time range check** against `.bss`/`.data` | cheap and catches the case — but it is a *board* range check being done in `kernel/`, so it needs a port-supplied predicate rather than a linker symbol. **Deferred**, noted so it is a decision and not an oversight |

### 4.3 What is banned, and what catches it

| Construct | Why | Caught by |
|---|---|---|
| `malloc` / `calloc` / `realloc` / `free` | rule 5 | post-link symbol check |
| `operator new` / `delete` (`_Znwj`, `_Znaj`, `_ZdlPv`, `_ZdaPv`) | rule 5 | post-link symbol check |
| `_sbrk` | the heap, one layer down | post-link symbol check |
| variable-length arrays | a runtime-sized stack allocation is still an allocation | `-Wvla -Werror=vla` |
| `alloca` | same, less visible | `-Walloca -Werror=alloca` |
| newlib `printf` / `sprintf` family | pulls in `malloc` for its buffers | post-link symbol check |
| `__cxa_atexit`, `__cxa_guard_acquire` | a hidden table and a hidden lock | `-fno-threadsafe-statics`, then the symbol check |
| unbounded recursion | the one genuinely dynamic thing left | **nothing automatic** — `-fstack-usage` and review |

`-Wvla` and `-Walloca` join the Makefile's `WARN` set in task 1.6; the first rows are then
enforced at compile time and the rest at link time.

The banned-printf row is why the console stays with the board's polled `uart_puts` /
`print_hex32`. Not not-invented-here: newlib's `printf` allocates. The panic path depends on
that choice twice over — no allocation, and no interrupts required.

### 4.4 Why "no heap" needs an explicit check

The intuitive enforcement — "if nothing provides `_sbrk`, a `malloc` call cannot link" —
**does not hold in this build.** Checked, not assumed: a one-file program calling `malloc`,
linked with the project's exact flags and `board/g474/linker.ld`, **links cleanly**, and `nm`
finds `malloc`, `_malloc_r` and `_sbrk` all present in flash.

```
   why it links anyway
   ├─ --specs=nosys.specs → libnosys.a DOES provide _sbrk (errno = ENOSYS, return -1),
   │                        so nothing is unresolved; the failure moves to RUNTIME,
   │                        where it is a NULL return — silent degradation, exactly
   │                        the failure mode the error policy exists to eliminate
   └─ --specs=nano.specs  → libc_nano.a, which /DISCARD/ does NOT list
                            (it lists libc.a, libm.a, libgcc.a — the same trap that
                             lets __libc_init_array survive for Reset_Handler)
```

So the enforcement has to be explicit. Two mechanisms, both cheap, and the policy is **both**:

**1. A linker-script assertion**, one line after `SECTIONS` in every board's `linker.ld`:

```ld
ASSERT(!DEFINED(malloc), "heap: malloc was linked in")
```

`DEFINED()` is true only if something actually defined the symbol, so it fires on code that
was linked in and stays silent otherwise. Verified against Arm GNU 15.3.Rel1 with this
project's script: the `malloc` program fails with `ld: heap: malloc was linked in`, and the
same program without the call links with no diagnostic — no false positive. This is the
better of the two: a hard error at the moment of the mistake, and no build step.

**2. A post-link symbol check on the ELF**, run by the build for every target and by CI on
every push:

```sh
arm-none-eabi-nm --defined-only build/$TARGET/mirtos-$TARGET.elf \
  | grep -Ew 'malloc|calloc|realloc|free|_sbrk|__cxa_atexit|__cxa_guard_acquire|_Znwj|_Znaj|_ZdlPv|_ZdaPv' \
  && { echo "static-allocation check FAILED"; exit 1; } || exit 0
```

`--defined-only` matters: an undefined reference cannot execute, and the check should fire on
code actually linked in. Kept even though the `ASSERT` subsumes most of it, because it covers
the whole banned list rather than one symbol per `ASSERT` line, it runs against an ELF
somebody else built, and a README reader can re-run it without rebuilding. Wiring both into
`make check-static` and CI is task 6.7; until then the `nm` half is run by hand — which is how
`CLAUDE.md`'s numbers were obtained.

### 4.5 Sizing the things that cannot grow

```
words = deepest call chain      (from -fstack-usage)
      +  9                      one hardware frame: 8 words + a possible STKALIGN pad
      +  8                      r4-r11, saved by switch.S
      +  margin                 trace, future fields
```

**Exactly one hardware exception frame ever lands on a thread stack, no matter how deeply
interrupts nest.** Entry from thread mode stacks onto PSP; the handler then runs in handler
mode, which on ARMv7-M always uses MSP, so every further nested exception stacks onto MSP:

```
   thread mode                  handler mode — ARMv7-M always uses MSP
   ┌─────────────────┐   IRQ    ┌──────────────────────────────────────┐
   │ PSP: thread     │  ─────►  │ MSP:  IRQ1 → IRQ2 → IRQ3 → HardFault │
   │      stack      │          │       every nesting cost lands here  │
   │  + 1 HW frame   │          │       (the 4 K .stack region)        │
   └─────────────────┘          └──────────────────────────────────────┘
    size for call depth          size for worst-case nesting
```

Nesting is a cost on the *ISR* stack, not on thirty thread stacks. The fault handlers are on
that same MSP budget, so a thread that overflows its own stack does not also deny the
HardFault handler room to run.

Starting numbers, to be replaced by measurement (task 6.3) and recorded per target:

| Thread | Start | Note |
|---|---|---|
| idle | 64 words (256 B) | a `WFI` loop; 17 words is the mechanical floor |
| a typical worker | 256 words (1 KiB) | trim after the first watermark run |
| anything formatting output | 256 words minimum | the formatter's buffers are automatic |

`MIRTOS_STACK_MIN_WORDS` is 32, and `thread_create` panics below it — 17 words of saved
context with nothing left over is not a stack, it is a fault waiting for the first call.

Method: fill at create → run the workload → scan for the high-water mark → trim to the peak
plus margin. The watermark is also v1's **only** overflow report — MPU guards are out of
scope, so overflow is detected after the fact, never prevented. A thread that overflowed reads
as 100% consumed, indistinguishable from one that merely came close; treat both as failures.

**MSP after `mirtos_start()`.** Once the first thread runs on PSP, the linker's 4 K `.stack`
is the interrupt stack and nothing else. The SVC start handler (task 2.3) therefore resets
MSP to `_estack` before returning into thread mode, reclaiming the frames `main()` left
behind — free RAM, and the ISR-stack watermark then means one thing rather than two.

### 4.6 What this buys the error policy

`thread_create`, `sem_init`, `mutex_init` and `queue_init` take storage the caller already
owns and fill it in. There is no resource to run out of ⇒ **none of them can fail** ⇒ none
returns a status ⇒ no caller has an error path to get wrong. The entire out-of-memory family
of failures is absent from the API rather than handled in it. That is the single largest
reason the status enum below has two error values.

---

## 5. Error policy

> **An error a correct program can hit at runtime is a return value. A broken contract is a
> bug, and a bug is loud.** Neither is allowed to become the other.

A kernel that returns `MIRTOS_ERR_PARAM` for a null thread function has converted a bug into
a value the caller will ignore. A kernel whose `assert()` vanishes under `NDEBUG` has
converted a bug into nothing at all.

### 5.1 Telling the two apart

```mermaid
flowchart TD
    Q{"Could a correctly written program hit this at runtime,<br/>from timing or data it does not control?"}
    Q -- yes --> R["Runtime condition<br/>caused by timing<br/>fixed by handling the return value<br/>routine in a working system"]
    Q -- no --> C["Contract violation<br/>caused by code<br/>fixed by editing the source<br/>never happens in a working system"]
    R --> RS["return mirtos_status_t"]
    C --> CS["mirtos_panic() — print, then halt"]
```

| Runtime condition | Contract violation |
|---|---|
| a semaphore is still 0 when the timeout expires | `prio == 40` |
| a queue is full because a producer ran ahead | unlocking a mutex you do not own |
| | `sleep()` from an ISR; a misaligned stack |

Anything on the right reported as a status is a bug the kernel has agreed to keep quiet
about. Anything on the left that panics is a kernel that reboots the product because a queue
filled up.

### 5.2 Status codes

```c
typedef enum {
    MIRTOS_OK          = 0,   /* the operation completed                      */
    MIRTOS_TIMEOUT     = 1,   /* a timed wait expired first                   */
    MIRTOS_WOULD_BLOCK = 2,   /* timeout was 0 and the call would have waited */
} mirtos_status_t;
```

**That is the whole runtime error surface of MiRTOS.** Static allocation removed every
out-of-memory failure; the classification above moved every parameter and misuse failure to
the panic path. What is left is "I waited and it did not happen" and "I did not want to
wait". The set is closed: adding a code is a change to this document first.

Each property is a decision:

- **`MIRTOS_OK == 0`** — `if (rc)` reads as "it failed", `if (rc == MIRTOS_OK)` as "it
  worked". Both correct; neither a trap.
- **Small and non-negative** — one byte under the packed-enum default, free in a trace entry.
  Unlike `thread_state_t` this is not layout-critical: a returned enum is promoted and passed
  in `r0` under AAPCS, so a caller's `-fno-short-enums` changes nothing about the ABI.
- **No overloading** — nothing returns "a count if positive, an error if negative". A
  returned value is a status or it is not a status.
- **No `errno`, no `mirtos_get_last_error()`** — a global last-error is not ISR-safe, not
  reentrant, and belongs to a threading model this kernel does not have. The return value is
  the only channel.
- **No status-to-string function in `kernel/`** — three enumerators do not need a table, and
  the kernel's `.rodata` stays empty of them. A demo that wants text writes the `switch`.
- **`__attribute__((warn_unused_result))` on every status-returning function**, with CI on
  `-Werror=unused-result`. This is the mechanism that stops return codes from becoming the
  quiet cousin of a compiled-out assert.

### 5.3 Timeouts

```c
#define MIRTOS_NO_WAIT   0u
#define MIRTOS_FOREVER   0xFFFFFFFFu
#define MIRTOS_MAX_DELAY 0x7FFFFFFFu   /* the wake_tick rollover bound */
```

| `timeout` argument | Possible returns |
|---|---|
| `MIRTOS_NO_WAIT` | `MIRTOS_OK`, `MIRTOS_WOULD_BLOCK` |
| `1 .. MIRTOS_MAX_DELAY` | `MIRTOS_OK`, `MIRTOS_TIMEOUT` |
| `MIRTOS_FOREVER` | `MIRTOS_OK` only |
| `MIRTOS_MAX_DELAY+1 .. FOREVER-1` | **panic** — a contract violation, not a clamp |

`MIRTOS_WOULD_BLOCK` and `MIRTOS_TIMEOUT` stay distinct even though both mean "you did not
get it": one says the resource was unavailable at that instant, the other that it stayed
unavailable for a measured interval. A poller and a waiter want different code.

The upper bound comes from the signed-difference deadline comparison in
[3.5](#35-alignment): a delay of 2^31 ticks or more computes a `wake_tick` that compares as
already expired. `MIRTOS_FOREVER` is exempt — a sentinel that never reaches the wake list,
not a duration.

### 5.4 The API, classified

| Function | Returns | Runtime failures | Panics on |
|---|---|---|---|
| `thread_create(tcb, fn, arg, prio, stack, words, name)` | `void` | — | `fn == NULL`, `prio >= 32`, `stack` not 8-aligned, `words` odd, `words < MIRTOS_STACK_MIN_WORDS`, called from an ISR |
| `mirtos_start()` | never returns | — | no thread created; called twice |
| `yield()` | `void` | — | called from an ISR |
| `sleep(ticks)` | `void` | — | `ticks > MIRTOS_MAX_DELAY`; called from an ISR |
| `sem_init(s, initial, max)` | `void` | — | `initial > max`, `max == 0` |
| `sem_take(s, timeout)` | status | `TIMEOUT`, `WOULD_BLOCK` | a blocking timeout from an ISR |
| `sem_give(s)` | status | `WOULD_BLOCK` (count is at `max`) | — |
| `sem_give_from_isr(s)` | status | `WOULD_BLOCK` | — |
| `mutex_init(m)` | `void` | — | — |
| `mutex_lock(m, timeout)` | status | `TIMEOUT`, `WOULD_BLOCK` | the caller already owns it (v1 mutexes are not recursive); called from an ISR |
| `mutex_unlock(m)` | `void` | — | not locked; caller is not the owner; called from an ISR |
| `queue_init(q, storage, elem_size, count)` | `void` | — | `storage == NULL` or misaligned, `elem_size == 0`, `count == 0` |
| `queue_send(q, item, timeout)` / `queue_receive(...)` | status | `TIMEOUT`, `WOULD_BLOCK` | `item == NULL`; a blocking timeout from an ISR |
| `queue_send_from_isr(...)` / `queue_receive_from_isr(...)` | status | `WOULD_BLOCK` | — |

Three rows are worth their reasoning:

- **A semaphore saturating at `max` is a runtime condition, not a bug.** An ISR giving faster
  than a thread takes is a timing outcome, like a full queue — so both `give` variants return
  a status. Otherwise an interrupt storm reboots the system.
- **Unlocking a mutex you do not own is a bug.** No timing makes a correct program do it. A
  return code would let an already-wrong release path carry on while someone else holds the
  mutex.
- **Blocking from an ISR panics.** `*_from_isr` exists precisely so ISR code has a
  non-blocking path; calling the blocking variant from a handler asks the scheduler to
  suspend an exception. Detecting it needs one architectural fact — `IPSR != 0` — which the
  kernel may not read directly (only `port.h`, never `core_armv7m.h`). See
  [open decision 3](#decision-3--the-error-policy-needs-two-functions-the-port-contract-does-not-have).

### 5.5 `MIRTOS_REQUIRE` and `MIRTOS_ASSERT`

Two macros, one mechanism, different blame:

```c
/* The caller broke the documented contract. Blame is outside the kernel. */
#define MIRTOS_REQUIRE(cond) \
    do { if (!(cond)) mirtos_panic(MIRTOS_PANIC_CONTRACT, #cond, __FILE__, __LINE__); } while (0)

/* A kernel invariant does not hold. Blame is inside the kernel. */
#define MIRTOS_ASSERT(cond) \
    do { if (!(cond)) mirtos_panic(MIRTOS_PANIC_INVARIANT, #cond, __FILE__, __LINE__); } while (0)
```

The split costs one argument and buys a panic line that says either *"contract violated at
app.c:42"* or *"invariant broken at sched.c:88"* — two very different next mornings. Every
"Panics on" entry above is a `MIRTOS_REQUIRE`; the numbered invariants in
[3.7](#37-invariants) are the `MIRTOS_ASSERT` candidates.

1. **Compiled in, in every configuration. There is no `NDEBUG` build.** An assert that
   disappears in release makes release a *different program* — one whose unchecked paths are
   exactly the ones the checks guarded, and whose bug reports come from the build that
   stopped checking. If a check is too expensive to ship, it was too expensive to write:
   delete it deliberately rather than letting a flag delete it silently.
2. **No side effects in the condition.** `MIRTOS_REQUIRE(queue_init(&q))` is a review failure
   even though the macro is always on, because the reader should not need the macro's
   compilation rules to know whether the program still works.
3. **O(1) and cheap.** Public-API boundaries, and invariants that are a compare and a branch.
   Walking the ready list on every switch is not an assert, it is a debugging session: it
   lives behind `MIRTOS_DEBUG_CHECKS`, used during Sprint 4's race work, never the default.
4. **Not on the switch path.** Nothing in `switch.S` or PendSV. Rule 4 keeps one switch path
   and rule 9 keeps critical sections short and measured; a check inside one is allowed only
   if it does not lengthen it measurably — in practice, the O(1) ones only.
5. **`mirtos_panic` is `noreturn` and `cold`**, so GCC puts the call out of line and the cost
   on the passing path is one compare and a not-taken branch.

### 5.6 What `mirtos_panic` may and may not do

It has to work in the worst context the system has: inside an ISR, with `BASEPRI` raised,
with the ready list possibly corrupt, possibly on a thread stack that has just overflowed.

```
   MIRTOS_REQUIRE / MIRTOS_ASSERT fails
        │
        ▼
   mirtos_panic(kind, cond, file, line)      weak in kernel/ → default: port_halt() only
        │                                    strong in apps/ → formats and prints
        ├─ raise PRIMASK     the ONE documented exception to rule 9 — a panic must stop
        │                    everything, including interrupts above the BASEPRI threshold.
        │                    Not a critical section; the end of the program.
        ├─ print one line    kind · cond · file · line · current->name if current is
        │                    plausible, over the POLLED uart (putchar_lp spins on TXE):
        │                    no lock, nothing schedulable, works on a corrupt kernel
        ├─ uart_flush()      spins on TC, so the bytes leave the shifter
        └─ port_halt()       mask, then BKPT #0 if DHCSR.C_DEBUGEN says a debugger is
                             attached, else spin forever (a blind BKPT with no debugger
                             escalates to a HardFault, so the bit is tested first)
```

- **It prints, then halts. It does not reset.** Halting suits a development kernel: the
  machine stays exactly as the bug left it, a debugger can be attached afterwards, and every
  stack is still there to walk. A shipped product would reset instead; out of scope for v1.
- **An interrupt-driven console would need a working kernel** — precisely what is in doubt.
  The polled one does not, and that is the whole reason the reporting path is affordable.
- **`DHCSR` and `BKPT` are DDI 0403 content**, so stopping cannot live in `kernel/` — see
  [open decision 3](#decision-3--the-error-policy-needs-two-functions-the-port-contract-does-not-have).
- **The message is the application's job.** The kernel may not include `board/`, and `apps/`
  sits on top of both, so the strong override is the only place a panic message and a UART
  can legally meet. It also gives the host tests their override for free.

### 5.7 What this policy deliberately does not do

| Not done | Because |
|---|---|
| no `NDEBUG`, no "release build" | one program, one behaviour |
| no status code for a contract violation | a code the caller ignores hides a bug exactly as well as a compiled-out assert does |
| **no clamping** | `prio = 40` does not become 31, and a 300-word stack request against a 250-word array does not become 250. Silently doing something adjacent to what the caller asked for is the same crime with better manners |
| no partial success | an operation completed or it did not |
| no C++ exceptions | `-fno-exceptions` is not being worked around. `Queue<T,N>::send` returns the same `mirtos_status_t`; `ScopedLock` locks with `MIRTOS_FOREVER` precisely so its constructor cannot fail — a constructor that fails without exceptions has nowhere to put the failure. Infallible construction is what makes RAII honest, and it is affordable only because static allocation made the create functions infallible too. Enforceable version: `docs/cpp_rules.md` (task 1.5) |

### 5.8 Testing a policy whose response is a halt

Two problems, one mechanism — the weak `mirtos_panic`, overridden differently in each place:

| Where | Override | Result |
|---|---|---|
| **Host tests** (`test/`) | record `(kind, cond, file, line)`, then `longjmp` back into the test | "rejects `prio == 32`" becomes an ordinary green test rather than a comment saying it should be. The main reason the weak-symbol arrangement is worth having at all |
| **On-target negative tests** (`apps/tests_on_target.c`) | the real one — the board genuinely stops, because that is the behaviour under test | they go last in the menu, the expected panic line is on the wire before the halt, and the operator reads it and presses reset |

A halt is easier to test against than a reset would have been: the pass criterion is a line of
text appearing on the console, not a record surviving a reboot intact.

**Cost is a number, so it gets measured rather than asserted.** The flash and cycle cost of
always-on checking goes into `docs/measurements.md` next to the C-vs-C++ table in task 5.5,
per target. The claim under test is that always-on checking is affordable; until it is
measured, that is a preference.

### 5.9 One refinement to alignment

[3.5](#35-alignment) says `port_stack_init` should round the top down and assert. Under this
policy **the assert is the mechanism**: the always-compiled `MIRTOS_REQUIRE` in
`thread_create` rejects a misaligned base or an odd word count before `port_stack_init` ever
runs. Keep the rounding as unreachable belt-and-braces if it costs nothing — but it is not the
defence, and it must never become the thing that makes a misaligned stack work.

---

## 6. Open decisions

Each changes something `CLAUDE.md` states as settled — the core data model for 1 and 2, the
frozen port contract for 3 — so each needs ratifying rather than assuming, and each lands with
an edit to `CLAUDE.md` in the same commit. That is the point of writing this document in
Sprint 1 rather than discovering it in Sprint 3.

### Decision 1 — one `next` cannot serve a waitlist and the wake list at once

*Blocks tasks 3.4 and 4.1.* A plain `sleep()` is fine — the thread is on the wake list and
nothing else. A *timed* block needs both lists at once, and has one link field:

```
   sleep()          [ wake list ] ── next ──►       ✔ one list, one link
   timed sem_take   [ waitlist  ] ── next ──►   ┐
                    [ wake list ] ── ?????? ──► ┘   ✘ two lists, one link
```

| Option | Cost | Tick cost |
|---|---|---|
| **(a) add `struct tcb *wake_next`** ✅ | +4 B → TCB 28 → exactly 32 | proportional to threads *expiring*, not existing |
| (b) drop the wake list, scan every TCB each tick | 0 B | O(n) in the highest-frequency ISR, every tick, growing with thread count |
| (c) keep one link, gate the scan on a global `next_deadline` (min of all deadlines) | one word | one compare on a common tick; the O(n) scan and min-recompute only on ticks where something expires — when you are doing work anyway |

**Recommendation: (a).** It is what the plan's "wake list" wording in 3.4 and 4.1 already
assumes, and 32 is a better number than 28. Keep (c) in mind if TCB size ever becomes the
binding constraint.

### Decision 2 — there is no state for "exited"

*Blocks the thread-exit row of the on-target menu.*

Adding `T_EXITED` to `thread_state_t` costs **zero bytes** — the field is one byte holding
four values — and removes the `T_BLOCKED` overloading described in
[3.8](#38-the-idle-thread-and-thread-exit). The only argument against is that `CLAUDE.md`
freezes a four-state enum. **Recommendation: add it.**

### Decision 3 — the error policy needs two functions the port contract does not have

*Blocks task 1.7.* Both are cases of the kernel needing a DDI 0403 fact the layer rule forbids
it from reaching for directly: `kernel/` may include `port.h` and nothing else, so anything in
`port/armv7em/core_armv7m.h` has to arrive through the contract — which `CLAUDE.md` lists as
frozen at seven functions.

| Addition | What it is | Why it is needed |
|---|---|---|
| `bool port_in_isr(void);` | `IPSR != 0`; `static inline` over one `MRS`, free at every call site | panic on a blocking call from an ISR, and correct deferred PendSV in `*_from_isr` |
| `void port_halt(void);` | mask interrupts, then `BKPT #0` if `DHCSR.C_DEBUGEN`, else spin. `noreturn` | where the panic path ends — and MiRTOS has no crash-handling module for it to live in |

The alternative is to drop the ISR check and let the weak `mirtos_panic` return into its
caller, which makes the policy's central claim — that contract violations are loud — false for
the violation most likely to be committed by someone new to the kernel.

**Recommendation: add both.** Freeze the contract at nine functions in 1.7, before any kernel
code exists to be broken by the change. The cost is two more functions per future port; for
ARMv6-M and ARMv8-M both are the same instructions.
