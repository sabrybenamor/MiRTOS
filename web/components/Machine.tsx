"use client";

import { useLayoutEffect, useRef, useState } from "react";
import {
  ASM,
  REG_GROUPS,
  REG_LABEL,
  STACK_META,
  TCB_META,
  TCB_WORDS,
  TYPED_REGS,
  frameState,
  framesOf,
  hex,
  pspDelta,
  pspFor,
  pspOwner,
  regKey,
  savedSpFor,
  stackUse,
  tcbKey,
  tcbValues,
  valueKind,
  wordKey,
  type RegState,
  type StackWord,
  type Step,
  type ThreadKey,
} from "@/lib/data";
import { useNode, useNodeLookup } from "@/components/Flights";

/* ============================ registers ============================ */
/* A status word is a set of bits, not a number, so xPSR, CONTROL, BASEPRI and
   ICSR decode underneath themselves rather than into a detached chip row. */

function decodeFor(r: string, regs: RegState): [string, boolean][] | null {
  if (r === "xpsr") {
    const ipsr = regs.xpsr & 0x1ff;
    return [
      ["T", (regs.xpsr & 0x01000000) !== 0],
      ["N", (regs.xpsr & 0x80000000) !== 0],
      ["Z", (regs.xpsr & 0x40000000) !== 0],
      ["C", (regs.xpsr & 0x20000000) !== 0],
      ["V", (regs.xpsr & 0x10000000) !== 0],
      [
        ipsr === 0
          ? "thread"
          : ipsr === 14
            ? "IPSR 14 PendSV"
            : ipsr === 15
              ? "IPSR 15 SysTick"
              : `IPSR ${ipsr}`,
        ipsr !== 0,
      ],
    ];
  }
  if (r === "control") {
    return [
      [`SPSEL ${regs.control & 2 ? "1 · PSP" : "0 · MSP"}`, (regs.control & 2) !== 0],
      [regs.control & 1 ? "unprivileged" : "privileged", (regs.control & 1) === 0],
    ];
  }
  if (r === "basepri") {
    return [
      [
        regs.basepri === 0 ? "nothing masked" : `masks prio ≥ ${regs.basepri >> 4}`,
        regs.basepri === 0,
      ],
    ];
  }
  if (r === "icsr") {
    const vect = regs.icsr & 0x1ff;
    return [
      ["PENDSVSET", (regs.icsr & 0x10000000) !== 0],
      [vect === 0 ? "none active" : `VECTACTIVE ${vect}`, vect !== 0],
    ];
  }
  return null;
}

export function Registers({
  regs,
  prevRegs,
  s,
  step,
}: {
  regs: RegState;
  prevRegs: RegState | null;
  s: Step;
  step: number;
}) {
  const moving = step === 5 || step === 9;
  return (
    <div>
      <div className="cap">
        <h2>Registers</h2>
        <span className="sub">{s.mode === "thread" ? "thread mode" : "handler mode"}</span>
      </div>

      {REG_GROUPS.map((g, gi) => (
        <div key={g.title}>
          <div className="rgroup">
            <span>{g.title}</span>
            {gi === 1 && moving && <em>moving now</em>}
          </div>
          <div
            className={
              "rlist" + (gi === 1 ? " callee" : "") + (gi === 1 && moving ? " live" : "")
            }
          >
            {g.regs.map((r) => (
              <RegRow
                key={r}
                reg={r}
                name={REG_LABEL[r] ?? r}
                value={regs[r]}
                width={r === "basepri" || r === "control" ? 2 : 8}
                fresh={prevRegs !== null && prevRegs[r] !== regs[r]}
                callee={gi === 1}
                activeSp={
                  (r === "msp" && s.spsel === "msp") || (r === "psp" && s.spsel === "psp")
                }
                decode={decodeFor(r, regs)}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function RegRow({
  reg,
  name,
  value,
  width,
  fresh,
  callee,
  activeSp,
  decode,
}: {
  reg: string;
  name: string;
  value: number;
  width: number;
  fresh: boolean;
  callee: boolean;
  activeSp: boolean;
  decode: [string, boolean][] | null;
}) {
  const bind = useNode(regKey(reg));
  const kind = TYPED_REGS.has(reg) ? valueKind(value) : null;
  return (
    <>
      <div
        ref={bind}
        className={
          "rrow" + (callee ? " callee" : "") + (fresh ? " fresh" : "") + (activeSp ? " sp" : "")
        }
      >
        <span className="rn">
          {activeSp && <b className="spflag">SP</b>}
          {name}
        </span>
        <span className="rv">
          <span key={value} className="roll">
            {hex(value, width)}
          </span>
        </span>
        <span className={"rk" + (kind ? " k-" + kind.kind : "")}>{kind?.label ?? ""}</span>
      </div>
      {decode && (
        <div className="rsub">
          {decode.map((c) => (
            <span key={c[0]} className={"bit" + (c[1] ? " set" : "")}>
              {c[0]}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

/* ============================ stacks ============================ */

export function StackColumn({ k, step, state }: { k: ThreadKey; step: number; state: string }) {
  const meta = STACK_META[k];
  const frames = framesOf(k);
  const rows = useRef<Record<number, HTMLDivElement | null>>({});
  const [tops, setTops] = useState<Record<number, number>>({});

  useLayoutEffect(() => {
    const measure = () => {
      const next: Record<number, number> = {};
      for (const [addr, el] of Object.entries(rows.current)) {
        if (el) next[Number(addr)] = el.offsetTop;
      }
      setTops(next);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const hwState = frameState(k, "hw", step);
  const swState = frameState(k, "sw", step);
  const psp = pspFor(k, step);
  const saved = savedSpFor(k, step);
  const use = stackUse(k, step);

  const row = (w: StackWord, tint: string, spent: boolean, landed: number) => (
    <WordRow
      key={w.addr}
      word={w}
      nodeKey={wordKey(k, w.addr)}
      tint={tint}
      spent={spent}
      landed={landed}
      innerRef={(el) => {
        rows.current[w.addr] = el;
      }}
    />
  );

  return (
    <div className={"stk " + (k === "A" ? "sa" : "sb")}>
      <div className={"cap " + (k === "A" ? "ta" : "tb")}>
        <h2>
          {meta.title} · {meta.thread}
        </h2>
        <span className="sub">{state}</span>
      </div>

      <div className="gauge">
        <div className="gbar">
          <span style={{ width: `${use.pct}%` }} />
        </div>
        <div className="gtext">
          <span>
            {use.used} of {use.total} words used
          </span>
          <span>grows ↓</span>
        </div>
      </div>

      <div className="wordlist">
        <div className="edge">
          <span>{hex(meta.top)}</span>
          <span>top</span>
        </div>

        {frames.locals.map((w) => row(w, "idle", false, -1))}

        <div className={"frame hw " + hwState}>
          <span className="flab">hardware · 8 words</span>
          {frames.hw.map((w, i) =>
            row(
              w,
              hwState === "waiting" ? "idle" : "hwf",
              hwState === "spent",
              step === 1 && k === "A" ? 7 - i : -1
            )
          )}
        </div>

        <div className={"frame " + (k === "A" ? "a " : "b ") + swState}>
          <span className="flab">switch.S · 8 words</span>
          {frames.sw.map((w, i) =>
            row(
              w,
              swState === "waiting" ? "idle" : k === "A" ? "af" : "bf",
              swState === "spent",
              step === 5 && k === "A" ? 7 - i : -1
            )
          )}
        </div>

        {frames.fill.map((w) => row(w, "idle", false, -1))}

        <div className="edge">
          <span>{hex(meta.base)}</span>
          <span>base · fill below</span>
        </div>

        <Pointer top={psp === null ? undefined : tops[psp]} label="PSP" cls="psp" />
        <Pointer top={saved === null ? undefined : tops[saved]} label="sp" cls="saved" />
      </div>
    </div>
  );
}

function Pointer({ top, label, cls }: { top?: number; label: string; cls: string }) {
  return (
    <div
      className={"ptr " + cls + (top === undefined ? " gone" : "")}
      data-label={label}
      style={{ transform: `translateY(${top ?? 0}px)` }}
    />
  );
}

function WordRow({
  word,
  nodeKey,
  tint,
  spent,
  landed,
  innerRef,
}: {
  word: StackWord;
  nodeKey: string;
  tint: string;
  spent: boolean;
  landed: number;
  innerRef: (el: HTMLDivElement | null) => void;
}) {
  const bind = useNode(nodeKey);
  const kind = valueKind(word.val);
  return (
    <div
      ref={(el) => {
        innerRef(el);
        bind?.(el);
      }}
      className={"word " + tint + (spent ? " spentw" : "") + (landed >= 0 ? " landed" : "")}
      style={landed >= 0 ? { animationDelay: landed * 46 + 540 + "ms" } : undefined}
    >
      <span className="wa">{hex(word.addr)}</span>
      <span className="wr">{word.reg}</span>
      <span className="wv">{hex(word.val)}</span>
      <span className={"wk k-" + kind.kind}>{kind.label}</span>
    </div>
  );
}

/* ============================ the SP rail ============================ */
/* There is one PSP register and two stacks. The chip lives in the gutter
   between the columns and slides across when `msr psp, r0` hands it over —
   which is the whole switch, in a single move. */

export function SpRail({ step }: { step: number }) {
  const lookup = useNodeLookup();
  const rail = useRef<HTMLDivElement | null>(null);
  const [y, setY] = useState<number | null>(null);
  const owner = pspOwner(step);
  const addr = owner ? pspFor(owner, step) : null;
  const delta = pspDelta(step);

  useLayoutEffect(() => {
    const place = () => {
      if (!rail.current || !owner || addr === null) {
        setY(null);
        return;
      }
      const row = lookup(wordKey(owner, addr));
      if (!row) {
        setY(null);
        return;
      }
      const r = row.getBoundingClientRect();
      const base = rail.current.getBoundingClientRect();
      setY(r.top - base.top + r.height / 2);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [step, owner, addr, lookup]);

  return (
    <div className="sprail" ref={rail}>
      <div className="railline" />
      <div
        className={"spchip" + (owner && y !== null ? " to-" + owner.toLowerCase() : " gone")}
        style={{ top: `${y ?? 0}px` }}
      >
        <b>PSP</b>
        <span>{addr === null ? "" : hex(addr)}</span>
        {delta !== null && (
          <em key={step}>
            {delta > 0 ? "+" : "−"}
            {Math.abs(delta)} B
          </em>
        )}
      </div>
    </div>
  );
}

/* ============================ switch.S ============================ */
const LINE_H = 20;

export function AsmListing({ s }: { s: Step }) {
  const active = s.asm.length ? s.asm[0] : -1;
  const span = s.asm.length || 1;
  return (
    <div>
      <div className="cap">
        <h2>PendSV_Handler</h2>
        <span className="sub">port/armv7em/switch.S</span>
      </div>
      <div className="asm">
        <div
          className={"asmmark" + (active < 0 ? " gone" : "")}
          style={{
            transform: `translateY(${Math.max(active, 0) * LINE_H}px)`,
            height: span * LINE_H - 3,
          }}
        />
        {ASM.map((a, i) => {
          const at = a.text.indexOf("@");
          return (
            <div key={i} className={"aline" + (s.asm.includes(i) ? " now" : "")}>
              {a.label ? (
                <span className="lb">{a.text}</span>
              ) : at >= 0 ? (
                <>
                  {a.text.slice(0, at)}
                  <span className="cm">{a.text.slice(at)}</span>
                </>
              ) : (
                a.text
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ============================ TCBs ============================ */
/* Drawn as the 28-byte layout it is rather than a list of properties: seven
   words, one of them four packed bytes with a spare one at offset 7. */

export function TcbPair({ step, prev, s }: { step: number; prev: number; s: Step }) {
  return (
    <div className="tcb">
      <div className="cap">
        <h2>Thread control blocks</h2>
        <span className="sub">28 B · align 4</span>
      </div>
      {(["A", "B"] as ThreadKey[]).map((k) => {
        const meta = TCB_META[k];
        const now = tcbValues(k, step, s);
        const before = prev < 0 ? null : tcbValues(k, prev, s);
        return (
          <div key={k} className={"tcbcard " + k.toLowerCase() + (s.cur === k ? " current" : "")}>
            <div className="tcbhead">
              <span>
                {meta.label} {hex(meta.addr)}
              </span>
              <span className="cur">← g_current</span>
            </div>

            {TCB_WORDS.map((w) => (
              <div key={w.off} className={"tword" + (w.off === 0 ? " field0" : "")}>
                <span className="toff">{w.off}</span>
                <div className={"tcells" + (w.cells.length > 1 ? " packed" : "")}>
                  {w.cells.map((c) => (
                    <TcbCellView
                      key={c.k}
                      nodeKey={tcbKey(k, c.k)}
                      name={c.name}
                      bytes={c.bytes}
                      isPad={c.k === "pad"}
                      value={c.k === "pad" ? "free" : now[c.k]}
                      fresh={!!before && c.k !== "pad" && before[c.k] !== now[c.k]}
                    />
                  ))}
                </div>
              </div>
            ))}

            <div className="tnote">offset 0 is the saved PSP — the one word switch.S writes</div>
          </div>
        );
      })}
    </div>
  );
}

function TcbCellView({
  nodeKey,
  name,
  bytes,
  isPad,
  value,
  fresh,
}: {
  nodeKey: string;
  name: string;
  bytes: number;
  isPad: boolean;
  value: string;
  fresh: boolean;
}) {
  const bind = useNode(nodeKey);
  return (
    <div
      ref={bind}
      className={"tcell" + (fresh ? " fresh" : "") + (isPad ? " pad" : "")}
      title={`${name} · ${bytes} byte${bytes === 1 ? "" : "s"}`}
    >
      <span className="tn">{name}</span>
      <span className="tv">{value}</span>
    </div>
  );
}
