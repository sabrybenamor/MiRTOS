# MiRTOS C++ rules

Rule 6: **C++ wraps C, never the reverse.** `cpp/mirtos.hpp` and `apps/*.cpp` sit on top of
`kernel/mirtos.h`; nothing in `kernel/` or `port/` ever calls up into C++. This page is the
enforceable form of that rule — the subset the C++ layer is written in, and what fails the
build when someone leaves it. `docs/design.md` carries the reasoning and is the authority;
the reasons below are deliberately one line each.

## 1. Banned features

| Banned | Why — one line | Enforced by |
|---|---|---|
| **Exceptions** — `throw`, `try`/`catch`, and any library path that throws | there is nowhere for a failure to go: the C API's only channel is a returned `mirtos_status_t`, and static allocation already made every create function infallible ([design §5.7](design.md#57-what-this-policy-deliberately-does-not-do)) | `-fno-exceptions` (live); `__cxa_throw` / `_Unwind_*` absent from the ELF |
| **RTTI** — `typeid`, `dynamic_cast` | runtime type queries for a system whose every object's type is fixed at link time, paid for in per-class `typeinfo` in flash | `-fno-rtti` (live) |
| **The heap** — `new`, `new[]`, `delete`, `delete[]`, and anything that reaches `malloc` | rule 5: no allocator means no allocation failure, which is exactly what lets construction be infallible ([design §4.3](design.md#43-what-is-banned-and-what-catches-it), [§4.6](design.md#46-what-this-buys-the-error-policy)) | `ASSERT(!DEFINED(malloc), ...)` in each `linker.ld` + `nm --defined-only` for `_Znwj` `_Znaj` `_ZdlPv` `_ZdaPv` `_sbrk` — **designed, not yet wired: task 6.7** |
| **Virtual by default** — `virtual` reached for as the normal way to vary behaviour | a vtable pointer in every object and an indirect call at every call site, bought for types that never actually vary; and a virtual destructor implies deleting through a base pointer, which is a heap this project does not have | **review — no flag catches this**; `__cxa_pure_virtual` in the symbol check is the only automatic half |

The first three are absolute. The fourth is a default, not a prohibition: vary behaviour with
templates (`Thread<StackWords>`, `Queue<T,N>`) and plain composition, and if a `virtual`
earns its place it needs a real call through a base pointer and a line in review saying so.
A virtual destructor never earns its place, because the operation it exists to make safe —
`delete` through a base pointer — is banned one row above.

Two flags in the Makefile's `CXXFLAGS` are already doing this work today
(`-fno-exceptions -fno-rtti`, alongside `-fno-threadsafe-statics`); the heap row is the one
that does **not** come for free, because `malloc` links cleanly under this project's flags
([design §4.4](design.md#44-why-no-heap-needs-an-explicit-check)). [§4](#4-enforcement--the-flags-and-the-link-check) is the full mapping of rule to mechanism, and marks what is live today.

## 2. The copy-deletion rule

> **Every type that owns kernel-registered state deletes all four of copy-construct,
> copy-assign, move-construct and move-assign.** `Thread<N>`, `ScopedLock`, `Queue<T,N>`, and
> any later wrapper around a `sem_t` or `mutex_t`. Four `= delete`s, written out, every time.

| Why | One line |
|---|---|
| the kernel's lists are **intrusive** | `next` lives inside the `tcb_t`, so the kernel's handle on an object *is its address* — a second copy at a second address is a second list node the kernel never linked ([design §4.1](design.md#41-who-owns-what)) |
| a copied TCB copies `state`, `sp` and `next` | it arrives already claiming to be `T_READY` on a list it is not on, breaking invariant 3 in a way no assert is watching for |
| move is deleted too, not defaulted | there is no re-register-at-a-new-address operation, and [§4.2](design.md#42-the-lifetime-rule)'s lifetime rule means everything is at a fixed static address anyway — nothing to move to |
| `ScopedLock` | two destructors for one acquire is a double unlock; exactly one release per acquire *is* the RAII contract |
| it costs nothing | deleted functions emit no code, and turn a runtime list corruption into a compile error at the line that made the copy |

**Write all four.** Declaring a destructor already suppresses the implicit *move*, while the
implicit *copy* is still generated (deprecated, but generated) — so relying on the implicit
rules gets you a silently copyable type. Spell them out:

```cpp
Thread(const Thread &)            = delete;
Thread &operator=(const Thread &) = delete;
Thread(Thread &&)                 = delete;
Thread &operator=(Thread &&)      = delete;
```

Two consequences that follow, not separate rules: these types are **passed and returned by
reference only** — a by-value parameter is a copy and now fails to compile, which is the
point — and there are **no factory functions**, because a returned-by-value `Thread` cannot
exist. Construction happens in place, at namespace scope or `static`, where the lifetime rule
requires it to be.

**Enforced by:** the compiler, at the point of use — the only rule on this page it catches
perfectly. Task 5.1 adds the belt-and-braces in `cpp/mirtos.hpp`:

```cpp
static_assert(!std::is_copy_constructible_v<Thread<64>>, "Thread must not be copyable");
static_assert(!std::is_move_constructible_v<Thread<64>>, "Thread must not be movable");
```

One trap the compiler does **not** catch: an unnamed `ScopedLock{m};` is a temporary, so it
locks and unlocks within the same full-expression and guards nothing. A named object is the
rule (`ScopedLock lk{m};`). Marking the class `[[nodiscard]]` may catch it — verify it
actually warns on Arm GNU 15.3 before relying on it, rather than assuming.

## 3. The static-initialisation-order rule

Task 1.2's probe established the sequence on this toolchain, and it is the ground everything
below stands on:

```
   Reset_Handler → .data copied → .bss zeroed → __libc_init_array → main() → mirtos_start()
                                                └─ .init_array, in LINK order
```

Two guarantees and one gap: within one translation unit constructors run in declaration order
(the probe asserts `0x123`); `.data` and `.bss` are provably already done; **order across
translation units is unspecified** — GCC coalesces each TU's initialisers into a single
`_GLOBAL__sub_I_*` thunk, and which thunk runs first is decided by the order object files
reach the linker. In this build that order comes from a `wildcard`. It is not a contract.

| # | Rule | Why |
|---|---|---|
| 1 | **No constructor may read state another TU's constructor wrote.** | cross-TU order is unspecified; a build that works today is one `wildcard` expansion away from not |
| 2 | A namespace-scope constructor **may** call the kernel's *registration* functions — `thread_create`, `sem_init`, `mutex_init`, `queue_init` | legal only because every one of them touches kernel state that lives in `.bss`, and zeroed `.bss` **is** a valid empty scheduler — which `Reset_Handler` has provably already done by then |
| 3 | It **may never** use a sync object, sleep, yield, or touch `current` | there is no scheduler before `main()`; `mirtos_start()` has not run, and invariant 2 does not hold yet |
| 4 | Behaviour **must not depend on the relative order of two same-priority threads** | registration order is link order, and the ready list is FIFO within a priority — the O(1) pick makes *priorities* deterministic, not declaration order. If the order matters, they wanted different priorities |
| 5 | A function-local `static` must be **initialised by a constant expression** | `-fno-threadsafe-statics` removes the *lock*, not the *laziness* — see below |
| 6 | A namespace-scope object must have a **trivial destructor** | a non-trivial one registers itself for an exit that never comes — see below |

Rule 2 is also a constraint on the kernel, and 1.6 has to honour it: **there must be no
`mirtos_init()` that a registration call requires to have run first.** If kernel state ever
needs more than zeroing, `Thread<N>`'s constructor stops being legal at static-init time and
this rule changes with it.

**Rule 5, checked rather than assumed** (Arm GNU 15.3.Rel1, cortex-m4, this project's exact
`CXXFLAGS`): a function-local static with a dynamic initialiser still emits its guard
variable — `_ZGVZ12local_staticvE1a` — but no `__cxa_guard_acquire`. The flag deleted the
mutex and left the lazy one-byte check, which is a non-atomic read-modify-write across a
preemption point: two threads reaching that line together can both run the constructor, or
one can use the object half-built. A constant-initialised static has no guard at all, because
it is initialised at link time and lands in `.data`/`.rodata`.

**Rule 6, same run:** `D g_dtor(3);` at namespace scope emitted an undefined reference to
`__aeabi_atexit` — the ARM EABI spelling, **not** the `__cxa_atexit` that
[design §4.3](design.md#43-what-is-banned-and-what-catches-it) puts on the banned-symbol list.
The symbol check has to grep for both, plus `_ZGV` for rule 5's guards, or it silently passes
the exact code it exists to catch. `Thread<N>` having no destructor is the same rule seen from
the other side: v1 has no thread delete, so there is nothing for one to do.

**Enforced by:** rules 1–4 are review — no flag models "before the scheduler exists". Rules 5
and 6 are the symbol check, once it greps for `__aeabi_atexit` and `_ZGV` (task 6.7).

## 4. Enforcement — the flags, and the link check

A rule with no mechanism is a preference. This is the mapping: every rule above, what fails
when it is broken, where that mechanism lives, and — honestly — whether it is live today.

| Rule | Mechanism | Lives in | Status |
|---|---|---|---|
| no exceptions ([§1](#1-banned-features)) | `-fno-exceptions` | `Makefile:44` `CXXFLAGS` | **live** |
| no RTTI ([§1](#1-banned-features)) | `-fno-rtti` | `Makefile:45` | **live** |
| no hidden guard lock ([§3](#3-the-static-initialisation-order-rule) rule 5) | `-fno-threadsafe-statics` | `Makefile:45` | **live** — but it removes the lock, not the laziness |
| no heap ([§1](#1-banned-features)) | `ASSERT(!DEFINED(malloc))` + `nm --defined-only` | `board/*/linker.ld`, `make check-static` | **neither is wired** — task 6.7 |
| no VLAs / `alloca` | `-Wvla -Walloca` + `-Werror=vla -Werror=alloca` | `Makefile:34` `WARN` | **not yet — task 1.6** |
| no ignored `mirtos_status_t` | `-Werror=unused-result` | `Makefile:34` `WARN` | **not yet — task 1.6** |
| copy-deletion ([§2](#2-the-copy-deletion-rule)) | the compiler, plus `static_assert` | `cpp/mirtos.hpp` | **live by construction** once 5.1 lands |
| static-init rules 1–4 ([§3](#3-the-static-initialisation-order-rule)) | review | — | **no mechanism exists** — no flag models "before the scheduler runs" |
| lazy local statics, static destructors ([§3](#3-the-static-initialisation-order-rule) rules 5–6) | `_ZGVZ` / `__aeabi_atexit` in the symbol check | `make check-static` | **task 6.7 — and the grep needs fixing first** |

### 4.1 The flags that are live

Verbatim from `Makefile:40–45`, and the reason the comment block sits there rather than here:

```make
# The freestanding C++ subset, enforced by flags (docs/cpp_rules.md):
#   -fno-exceptions          no unwind tables, no __cxa_throw
#   -fno-rtti                no typeinfo
#   -fno-threadsafe-statics  no __cxa_guard_acquire lock around function statics
CXXFLAGS := -std=c++17 $(COMMON) \
           -fno-exceptions -fno-rtti -fno-threadsafe-statics
```

`WARN` and `COMMON` are shared by `CFLAGS` and `CXXFLAGS` (`Makefile:34–38`), which is the
point: **a C++ file is held to exactly the C standard**, and a warning is added in one place.
Task 1.6's additions go into `WARN`, so they land on both languages at once:

```make
WARN := -Wall -Wextra -Wvla -Walloca -Werror=vla -Werror=alloca -Werror=unused-result
```

### 4.2 The link check, corrected

The heap ban does not come for free: `malloc` links cleanly under this project's flags,
because `nosys.specs` supplies `_sbrk` and `/DISCARD/` never lists `libc_nano.a`
([design §4.4](design.md#44-why-no-heap-needs-an-explicit-check)). So the check is the
enforcement — and while writing this page it was run against the toolchain rather than
assumed. Arm GNU 15.3.Rel1, cortex-m4, this project's exact `CXXFLAGS`, three holes:

| The grep in design §4.4 looks for | What g++ actually emits | What slips through |
|---|---|---|
| `_ZdlPv`, matched with `grep -Ew` | **`_ZdlPvj`** — C++14 sized deallocation | a plain `delete p;` |
| `__cxa_atexit` | **`__aeabi_atexit`** — the ARM EABI spelling | any namespace-scope object with a non-trivial destructor |
| — | **`_ZGVZ...`** guard variables | a lazily-initialised function-local static: `-fno-threadsafe-statics` deleted `__cxa_guard_acquire`, the very symbol the check was watching for |

Corrected, and the form `make check-static` should take in task 6.7 — two passes, because the
C names want `-w` (so `free` does not match `_free_list`) while the mangled names must match
as substrings:

```sh
ELF=build/$TARGET/mirtos-$TARGET.elf

arm-none-eabi-nm --defined-only "$ELF" \
  | grep -Ew 'malloc|calloc|realloc|free|_sbrk|__cxa_atexit|__aeabi_atexit|__cxa_guard_acquire|__cxa_pure_virtual' \
  && { echo "static-allocation check FAILED (C runtime)"; exit 1; }

arm-none-eabi-nm --defined-only "$ELF" \
  | grep -E '_Zn[wa][jm]|_Zd[la]Pv[jm]?|_ZGVZ' \
  && { echo "static-allocation check FAILED (C++ runtime)"; exit 1; }

exit 0
```

`--defined-only` is deliberate: an undefined reference cannot execute, and the check should
fire on code actually linked in.

The linker-script half is the better of the two — a hard error at the moment of the mistake,
no build step — and goes after the closing brace of `SECTIONS` in **every** board's script
(`board/g474/linker.ld:205`; `board/h723/` inherits it in task 5.7):

```ld
ASSERT(!DEFINED(malloc), "heap: malloc was linked in")
ASSERT(!DEFINED(_Znwj),  "heap: operator new was linked in")
```

The `malloc` line is verified against this toolchain and this script — it fires on a program
that calls `malloc`, and stays silent on one that does not. The `_Znwj` line is the same form
applied to `operator new` and has **not** been checked; verify it before relying on it.

`board/g474/linker.ld` carries three `ASSERT`s today — stack alignment, `.noinit` overflow,
`.bss` growing into the stack — and **neither of the two above is among them**. Until task
6.7 wires both halves into `make check-static` and CI, the `nm` pass is run by hand, which is
how `CLAUDE.md`'s "no `malloc`, `_sbrk`, `__cxa_guard_*` or `__cxa_atexit`" line was obtained
— a run that, per the table above, could not have caught `_ZdlPvj` or `__aeabi_atexit` had
they been there.

**A row whose Status says "not yet" is aspirational, and is marked so on purpose.** The
marking is the deal: no rule on this page claims an enforcement it does not have, and a row
loses its qualifier the day the mechanism lands.
