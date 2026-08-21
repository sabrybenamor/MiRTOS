"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FAB, REG_STATES, STEPS, hex, runsOf, touched } from "@/lib/data";
import { FlightProvider } from "@/components/Flights";
import { AsmListing, Registers, SpRail, StackColumn, TcbPair } from "@/components/Machine";
import MemoryMap from "@/components/MemoryMap";
import ThemeToggle from "@/components/ThemeToggle";

const LAST = STEPS.length - 1;
const N = STEPS.length;
const PLAY_MS = 2100;

/* lane runs never change — compute them once */
const MODE_RUNS = runsOf((st) => st.mode);
const THREAD_RUNS = runsOf((st) => st.cur);

const Icon = {
  prev: (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M8 1.5 3.5 6 8 10.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  next: (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M4 1.5 8.5 6 4 10.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  play: (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M3 2l7 4-7 4V2z" fill="currentColor" />
    </svg>
  ),
  pause: (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M3.5 2.5v7M8.5 2.5v7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  ),
  reset: (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2.5 6a3.5 3.5 0 1 0 1.1-2.55" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M2.2 1.8v2.1h2.1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
};

export default function SwitchBench() {
  const [{ cur, prev }, setPos] = useState({ cur: 0, prev: -1 });
  const [playing, setPlaying] = useState(false);
  const dir = useRef(1);

  const go = useCallback((i: number) => {
    setPos((p) => {
      const next = Math.max(0, Math.min(LAST, i));
      if (next === p.cur) return p;
      dir.current = next > p.cur ? 1 : -1;
      return { cur: next, prev: p.cur };
    });
  }, []);

  const jump = useCallback(
    (i: number) => {
      setPlaying(false);
      go(i);
    },
    [go]
  );

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setPos((p) => {
        if (p.cur >= LAST) return p;
        dir.current = 1;
        return { cur: p.cur + 1, prev: p.cur };
      });
    }, PLAY_MS);
    return () => window.clearInterval(id);
  }, [playing]);

  useEffect(() => {
    if (playing && cur >= LAST) setPlaying(false);
  }, [playing, cur]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") jump(cur + 1);
      else if (e.key === "ArrowLeft") jump(cur - 1);
      else if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cur, jump]);

  const s = STEPS[cur];
  const regs = REG_STATES[cur];
  const prevRegs = prev < 0 ? null : REG_STATES[prev];

  return (
    <FlightProvider step={cur} direction={dir.current}>
      <div className="page">
        <header className="mast">
          <div>
            <h1 className="wordmark">
              MiRTOS <em>switch bench</em>
            </h1>
            <p className="spec">
              NUCLEO-G474RE · <b>Cortex-M4</b> · ARMv7E-M · FPU off · EXC_RETURN{" "}
              <b>0xFFFFFFFD</b> · SysTick 1 kHz
            </p>
            <p className="blurb">
              One PendSV context switch, stepped word by word — what the hardware stacks, what{" "}
              <span className="mono">switch.S</span> saves, and where all thirty-two of those bits
              land in SRAM1.
            </p>
          </div>
          <ThemeToggle />
        </header>

        <div className="scrub">
          <div className="tport">
            <button
              className="tbtn"
              onClick={() => jump(cur - 1)}
              disabled={cur === 0}
              aria-label="Previous step"
              title="Previous step (←)"
            >
              {Icon.prev}
            </button>
            <button
              className="tbtn go"
              onClick={() => jump(cur + 1)}
              disabled={cur === LAST}
              aria-label="Next step"
              title="Next step (→)"
            >
              {Icon.next}
            </button>
            <button
              className="tbtn"
              onClick={() => {
                if (playing) return setPlaying(false);
                if (cur === LAST) go(0);
                setPlaying(true);
              }}
              aria-label={playing ? "Pause" : "Run the whole switch"}
              title="Run (space)"
            >
              {playing ? Icon.pause : Icon.play}
            </button>
            <button className="tbtn" onClick={() => jump(0)} aria-label="Reset" title="Reset">
              {Icon.reset}
            </button>
          </div>

          <div className="track">
            <div className="dots">
              <div className="track-line" />
              <div
                className="track-fill"
                style={{ left: `${(0.5 / N) * 100}%`, width: `${(cur / N) * 100}%` }}
              />
              <div className="nodes">
                {STEPS.map((st, i) => (
                  <button
                    key={st.tag}
                    className={
                      "node" +
                      (st.hw ? " hard" : "") +
                      (i === cur ? " now" : i < cur ? " done" : "")
                    }
                    onClick={() => jump(i)}
                    aria-label={`Step ${i}: ${st.name}`}
                  >
                    <span className="lab">
                      {i} · {st.tag}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="lanes">
              <div className="lane">
                {MODE_RUNS.map((r) => (
                  <span
                    key={r.from}
                    className={
                      "lseg mode-" + r.value + (cur >= r.from && cur <= r.to ? " on" : "")
                    }
                    style={{
                      left: `${(r.from / N) * 100}%`,
                      width: `${((r.to - r.from + 1) / N) * 100}%`,
                    }}
                  >
                    {r.to > r.from ? (r.value === "thread" ? "thread mode" : "handler mode") : ""}
                  </span>
                ))}
              </div>
              <div className="lane">
                {THREAD_RUNS.map((r) => (
                  <span
                    key={r.from}
                    className={"lseg cur-" + r.value + (cur >= r.from && cur <= r.to ? " on" : "")}
                    style={{
                      left: `${(r.from / N) * 100}%`,
                      width: `${((r.to - r.from + 1) / N) * 100}%`,
                    }}
                  >
                    {r.value === "A" ? "g_current → tcb_a" : "g_current → tcb_b"}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="counter">
            <b>
              {String(cur).padStart(2, "0")}/{LAST}
            </b>
            <span className="nm">{s.name}</span>
          </div>
        </div>

        <section className="narr">
          <p>
            <span className={"actor" + (s.hw ? " hard" : "")}>
              {s.who} — {s.whoDetail}
            </span>
            {/* authored, static HTML from lib/data.ts */}
            <span dangerouslySetInnerHTML={{ __html: s.text }} />
          </p>
          <div className="readout">
            <div className={s.mode === "handler" ? "lit" : ""}>
              <span>mode</span>
              <b>{s.mode === "thread" ? "thread" : "handler"}</b>
            </div>
            <div>
              <span>SP is</span>
              <b>{s.spsel === "psp" ? "PSP" : "MSP"}</b>
            </div>
            <div>
              <span>g_current</span>
              <b>{s.cur === "A" ? "tcb_a" : "tcb_b"}</b>
            </div>
            <div className={regs.lr === 0xfffffffd ? "lit" : ""}>
              <span>LR holds</span>
              <b>{regs.lr === 0xfffffffd ? "EXC_RETURN" : hex(regs.lr)}</b>
            </div>
          </div>
        </section>

        <div className="touchline">
          <span className="lead">this step touches</span>
          {touched(s.mem).map((t) => (
            <span key={t.region.id} className="zone">
              <i style={{ background: t.region.color }} />
              {t.region.name}
              <span>→</span>
              {t.sections.map((sec) => (
                <button
                  key={sec.id}
                  className="obname"
                  onClick={() =>
                    document
                      .getElementById("mem-" + sec.id)
                      ?.scrollIntoView({ behavior: "smooth", block: "center" })
                  }
                  title={"Show " + sec.name + " on the memory map"}
                >
                  {sec.name.split("  ")[0]}
                </button>
              ))}
            </span>
          ))}
        </div>

        <div className="board">
          <div className="board-grid">
            <Registers regs={regs} prevRegs={prevRegs} s={s} step={cur} />

            <div className="stackpair">
              <StackColumn k="A" step={cur} state={s.sa} />
              <SpRail step={cur} />
              <StackColumn k="B" step={cur} state={s.sb} />
              <p className="mspline">
                <b>MSP</b> <span className="mono">0x20014000</span> — the kernel stack at the top of
                SRAM1, where every handler runs. It is never one of these two, and the switch never
                writes to it.
              </p>
            </div>

            <div className="side">
              <AsmListing s={s} />
              <TcbPair step={cur} prev={prev} s={s} />
            </div>
          </div>
        </div>

        <section className="sched">
          <div>
            <div className="bits">
              {Array.from({ length: 32 }, (_, n) => 31 - n).map((i) => (
                <div
                  key={i}
                  className={
                    "bcell" +
                    (((s.bitmap >>> i) & 1) === 1 ? " set" : "") +
                    (s.pick === i ? " pick" : "")
                  }
                  title={`bit ${i} → priority ${31 - i}`}
                >
                  {i % 4 === 0 ? i : ""}
                </div>
              ))}
            </div>
            <div className="bitkey">
              <span>bit 31 · priority 0 · highest</span>
              <span className="mono">ready_bitmap = {hex(s.bitmap)}</span>
              <span>bit 0 · priority 31</span>
            </div>
          </div>
          <p>
            <span className="eq">next = 31 − __CLZ(ready_bitmap)</span>
            {s.pick !== undefined
              ? "CLZ is two, so bit 29 wins: priority 2, uart. One instruction, whether there are three threads or thirty."
              : cur >= 2
                ? "uart is ready at priority 2 and outranks the running blink at 3. Bit 24 is the idle thread — it is the reason this word can never be zero."
                : "blink runs at priority 3 (bit 28); idle is always ready at 7 (bit 24). uart is asleep, so bit 29 is clear."}
          </p>
        </section>

        <section className="fab">
          <div>
            <div className="cap">
              <h2>A thread that has never run</h2>
              <span className="sub">port_stack_init()</span>
            </div>
            <p>
              The switch has no special case for a brand-new thread. <code>thread_create()</code>{" "}
              fabricates the same sixteen words on its stack that a real switch would have left
              there, so the first entry into a thread is an ordinary exception return — the
              hardware unstacks a frame that no exception ever pushed.
            </p>
            <p>
              <code>xPSR</code> carries only the Thumb bit. <code>PC</code> is the thread function.{" "}
              <code>LR</code> is <code>thread_exit</code>, so a thread that returns lands somewhere
              deliberate instead of off the end of the world. Saved <code>sp</code> points at the{" "}
              <code>r4</code> slot, 64 bytes below an 8-byte-aligned top — so it is 8-byte aligned
              too, and every switch after it keeps that for free.
            </p>
          </div>
          <div className="fabcols">
            <div>
              <div className="fabhead">unstacked by hardware</div>
              {FAB.slice(0, 8).map((f) => (
                <div key={f[0]} className="word hwf">
                  <span className="wa">{f[0]}</span>
                  <span className="wr">{f[1]}</span>
                  <span className="wv">{f[2] === 0 && f[3] ? f[3] : hex(f[2])}</span>
                </div>
              ))}
            </div>
            <div>
              <div className="fabhead">popped by switch.S</div>
              {FAB.slice(8).map((f) => (
                <div key={f[0]} className="word af">
                  <span className="wa">{f[0]}</span>
                  <span className="wr">{f[1]}</span>
                  <span className="wv">{hex(f[2])}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <MemoryMap lit={s.mem} />

        <footer className="foot">
          <div>
            <h3>What is real here</h3>
            <p>
              Region origins and section addresses come from <code>board/g474/linker.ld</code> and
              the current <code>build/g474/mirtos-g474.map</code>. The TCB layout and the argument
              for keeping <code>sp</code> at offset 0 come from <code>docs/design.md</code>. The
              kernel objects in <code>.bss</code> and the <code>PendSV_Handler</code> listing are
              the Sprint 2/3 design — <code>kernel/</code> and <code>switch.S</code> are still
              empty. Register values are representative, not captured from silicon.
            </p>
          </div>
          <div>
            <h3>Why the frame is pushed once</h3>
            <p>
              SysTick takes the exception and stacks eight words on thread A&apos;s PSP. Returning
              with PendSV already pending, the core tail-chains straight into it — no unstack, no
              re-stack — so the frame PendSV finds is the one SysTick&apos;s entry pushed. That is
              the whole reason PendSV sits at the lowest priority.
            </p>
          </div>
          <div>
            <h3>Rules on display</h3>
            <p>
              One switch path for yield, block, sleep and preemption. Pending PendSV is ICSR bit 28
              plus <em>both</em> DSB and ISB — the M4 forgives a missing barrier, the M7 does not.
              Criticals use BASEPRI, never PRIMASK. The FPU is off, so EXC_RETURN is always{" "}
              <code>0xFFFFFFFD</code> and one <code>switch.S</code> serves M3, M4 and M7.
            </p>
          </div>
          <div>
            <h3>Controls</h3>
            <p>
              <code>←</code> and <code>→</code> step, <code>space</code> runs. Click any dot on the
              track to jump, or an object name above to find it on the map. Source:{" "}
              <a href="https://github.com/sabrybenamor/MiRTOS" target="_blank" rel="noreferrer">
                github.com/sabrybenamor/MiRTOS
              </a>
              .
            </p>
          </div>
        </footer>
      </div>
    </FlightProvider>
  );
}
