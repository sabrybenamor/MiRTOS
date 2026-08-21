/* ---------------------------------------------------------------------------
 * The whole model behind the bench.
 *
 * Addresses and section sizes come from board/g474/linker.ld and
 * build/g474/mirtos-g474.map. Anything flagged `plan: true` is the Sprint 2/3
 * design in docs/design.md, not code that exists yet — kernel/ and
 * port/armv7em/switch.S are still empty placeholders. Register values are
 * representative of a run, not captured from silicon.
 * ------------------------------------------------------------------------- */

export type ThreadKey = "A" | "B";

export interface Section {
  id: string;
  name: string;
  addr: number;
  size: number;
  c: string;
  plan?: boolean;
}

export interface Region {
  id: string;
  name: string;
  origin: number;
  len: number;
  attr: string;
  color: string;
  openByDefault?: boolean;
  sections: Section[];
  emptyNote?: string;
}

export interface StackWord {
  addr: number;
  reg: string;
  val: number;
  kind: "" | "hw" | "sw" | "fill";
}

export type RegState = Record<string, number>;

export interface Step {
  tag: string;
  name: string;
  who: string;
  whoDetail: string;
  hw?: boolean;
  mode: "thread" | "handler";
  spsel: "psp" | "msp";
  cur: ThreadKey;
  sa: string;
  sb: string;
  bitmap: number;
  pick?: number;
  mem: string[];
  asm: number[];
  regs?: RegState;
  /* authored HTML — static strings from this file only */
  text: string;
}

export function hex(v: number, w = 8): string {
  return "0x" + (v >>> 0).toString(16).toUpperCase().padStart(w, "0");
}

export function sizeLabel(n: number): string {
  if (n === 0) return "0 B";
  if (n < 1024) return n + " B";
  const k = n / 1024;
  return (Number.isInteger(k) ? k : Math.round(k * 10) / 10) + " K";
}

/* ================= memory ================= */
export const REGIONS: Region[] = [
  {
    id: "flash",
    name: "FLASH",
    origin: 0x08000000,
    len: 512 * 1024,
    attr: "rx",
    color: "var(--flash)",
    sections: [
      { id: "isr_vector", name: ".isr_vector", addr: 0x08000000, size: 0x1d8, c: "var(--flash)" },
      { id: "text", name: ".text", addr: 0x080001d8, size: 0x2a8, c: "var(--flash)" },
      { id: "rodata", name: ".rodata", addr: 0x08000480, size: 0x5c, c: "var(--flash)" },
      { id: "init_array", name: ".init_array", addr: 0x080004dc, size: 0x4, c: "var(--flash)" },
      { id: "sidata", name: "_sidata (.data LMA)", addr: 0x080004e0, size: 0x4, c: "var(--ink3)" },
    ],
  },
  {
    id: "sram1",
    name: "SRAM1",
    origin: 0x20000000,
    len: 80 * 1024,
    attr: "xrw",
    color: "var(--ink2)",
    openByDefault: true,
    sections: [
      { id: "g_current", name: "g_current", addr: 0x20000000, size: 4, c: "var(--ink3)", plan: true },
      { id: "g_bitmap", name: "g_ready_bitmap", addr: 0x20000004, size: 4, c: "var(--ink3)", plan: true },
      { id: "g_ready", name: "g_ready[8]", addr: 0x20000008, size: 32, c: "var(--ink3)", plan: true },
      { id: "g_tick", name: "g_tick", addr: 0x20000028, size: 4, c: "var(--ink3)", plan: true },
      { id: "tcb_idle", name: "tcb_idle", addr: 0x2000002c, size: 28, c: "var(--ink3)", plan: true },
      { id: "tcb_a", name: "tcb_a  (blink)", addr: 0x20000048, size: 28, c: "var(--ta)", plan: true },
      { id: "tcb_b", name: "tcb_b  (uart)", addr: 0x20000064, size: 28, c: "var(--tb)", plan: true },
      { id: "stack_a", name: "stack_a (blink)", addr: 0x20000400, size: 1024, c: "var(--ta)", plan: true },
      { id: "stack_b", name: "stack_b (uart)", addr: 0x20000800, size: 1024, c: "var(--tb)", plan: true },
      { id: "stack_idle", name: "idle_stack", addr: 0x20000c00, size: 512, c: "var(--ink3)", plan: true },
      { id: "msp_stack", name: ".stack  (MSP)", addr: 0x20013000, size: 4096, c: "var(--tb)" },
    ],
  },
  {
    id: "sram2",
    name: "SRAM2",
    origin: 0x20014000,
    len: 16 * 1024,
    attr: "xrw",
    color: "var(--amber)",
    sections: [
      { id: "noinit", name: ".noinit (crash record)", addr: 0x20017f00, size: 256, c: "var(--amber)" },
    ],
  },
  {
    id: "ccm",
    name: "CCMRAM",
    origin: 0x10000000,
    len: 32 * 1024,
    attr: "xrw",
    color: "var(--ccm)",
    sections: [],
    emptyNote:
      "Nothing is placed here in v1. 32 K of tightly-coupled RAM left on the table — no linker section points at it.",
  },
];

/* ================= stacks ================= */
function words(top: number, spec: [string, number, StackWord["kind"]][]): StackWord[] {
  return spec.map((r, i) => ({ addr: top - 4 * (i + 1), reg: r[0], val: r[1], kind: r[2] }));
}

export const A_WORDS = words(0x200007a8, [
  ["", 0x0000000b, ""],
  ["", 0x20000a14, ""],
  ["xPSR", 0x21000000, "hw"],
  ["PC", 0x080002f4, "hw"],
  ["LR", 0x080002c9, "hw"],
  ["r12", 0x00000000, "hw"],
  ["r3", 0x0000000a, "hw"],
  ["r2", 0x20000c00, "hw"],
  ["r1", 0x00000001, "hw"],
  ["r0", 0x40021000, "hw"],
  ["r11", 0x00000000, "sw"],
  ["r10", 0xe000e010, "sw"],
  ["r9", 0x00000000, "sw"],
  ["r8", 0x0000002a, "sw"],
  ["r7", 0x20000048, "sw"],
  ["r6", 0x00000003, "sw"],
  ["r5", 0x080004a0, "sw"],
  ["r4", 0x00000064, "sw"],
  ["", 0xa5a5a5a5, "fill"],
  ["", 0xa5a5a5a5, "fill"],
]);

export const B_WORDS = words(0x20000ba8, [
  ["", 0x00000048, ""],
  ["", 0x2000006c, ""],
  ["xPSR", 0x01000000, "hw"],
  ["PC", 0x08000348, "hw"],
  ["LR", 0x0800031d, "hw"],
  ["r12", 0x00000000, "hw"],
  ["r3", 0x000000c0, "hw"],
  ["r2", 0x00000000, "hw"],
  ["r1", 0x00000048, "hw"],
  ["r0", 0x40008000, "hw"],
  ["r11", 0x00000001, "sw"],
  ["r10", 0x00000000, "sw"],
  ["r9", 0x40008000, "sw"],
  ["r8", 0x00000000, "sw"],
  ["r7", 0x20000064, "sw"],
  ["r6", 0x00000010, "sw"],
  ["r5", 0x08000510, "sw"],
  ["r4", 0x0000000d, "sw"],
  ["", 0xa5a5a5a5, "fill"],
  ["", 0xa5a5a5a5, "fill"],
]);

export const STACK_META = {
  A: { title: "stack_a", thread: "blink", base: 0x20000400, top: 0x20000800, cls: "stk-a" },
  B: { title: "stack_b", thread: "uart", base: 0x20000800, top: 0x20000c00, cls: "stk-b" },
} as const;

/* the frame port_stack_init() fabricates for a thread that has never run */
export const FAB: [string, string, number, string][] = [
  ["top-4", "xPSR", 0x01000000, "Thumb bit set; nothing else"],
  ["top-8", "PC", 0, "entry"],
  ["top-12", "LR", 0, "thread_exit"],
  ["top-16", "r12", 0x00000000, ""],
  ["top-20", "r3", 0x00000000, ""],
  ["top-24", "r2", 0x00000000, ""],
  ["top-28", "r1", 0x00000000, ""],
  ["top-32", "r0", 0, "arg"],
  ["top-36", "r11", 0xa5a5a5a5, ""],
  ["top-40", "r10", 0xa5a5a5a5, ""],
  ["top-44", "r9", 0xa5a5a5a5, ""],
  ["top-48", "r8", 0xa5a5a5a5, ""],
  ["top-52", "r7", 0xa5a5a5a5, ""],
  ["top-56", "r6", 0xa5a5a5a5, ""],
  ["top-60", "r5", 0xa5a5a5a5, ""],
  ["top-64", "r4", 0xa5a5a5a5, "saved sp points here"],
];

/* ================= registers ================= */
export const BASE_REGS: RegState = {
  r0: 0x40021000,
  r1: 0x00000001,
  r2: 0x20000c00,
  r3: 0x0000000a,
  r4: 0x00000064,
  r5: 0x080004a0,
  r6: 0x00000003,
  r7: 0x20000048,
  r8: 0x0000002a,
  r9: 0x00000000,
  r10: 0xe000e010,
  r11: 0x00000000,
  r12: 0x00000000,
  msp: 0x20014000,
  psp: 0x200007a0,
  lr: 0x080002c9,
  pc: 0x080002f0,
  xpsr: 0x21000000,
  basepri: 0x00000000,
  control: 0x00000002,
  icsr: 0x00000000,
};

export const REG_GROUPS: { title: string; regs: string[]; cls?: string }[] = [
  { title: "caller-saved · stacked by hardware", regs: ["r0", "r1", "r2", "r3", "r12"] },
  {
    title: "callee-saved · stacked by switch.S",
    regs: ["r4", "r5", "r6", "r7", "r8", "r9", "r10", "r11"],
    cls: "callee",
  },
  { title: "special", regs: ["msp", "psp", "lr", "pc", "xpsr"] },
  { title: "system", regs: ["basepri", "control", "icsr"] },
];

export const REG_LABEL: Record<string, string> = {
  msp: "MSP",
  psp: "PSP",
  lr: "LR",
  pc: "PC",
  xpsr: "xPSR",
  basepri: "BASEPRI",
  control: "CONTROL",
  icsr: "ICSR",
};

/* ================= the handler ================= */
export const ASM: { text: string; label?: boolean }[] = [
  { text: "PendSV_Handler:", label: true },
  { text: "    mrs     r0, psp" },
  { text: "    isb" },
  { text: "    stmdb   r0!, {r4-r11}" },
  { text: "    ldr     r3, =g_current" },
  { text: "    ldr     r2, [r3]" },
  { text: "    str     r0, [r2]            @ sp is field 0" },
  { text: "    push    {r3, lr}            @ lr = EXC_RETURN" },
  { text: "    bl      sched_pick" },
  { text: "    pop     {r3, lr}" },
  { text: "    ldr     r2, [r3]" },
  { text: "    ldr     r0, [r2]" },
  { text: "    ldmia   r0!, {r4-r11}" },
  { text: "    msr     psp, r0" },
  { text: "    bx      lr                  @ 0xFFFFFFFD" },
];

/* ================= TCB ================= */
export const TCB_FIELDS: { off: number; name: string; k: string }[] = [
  { off: 0, name: "sp", k: "sp" },
  { off: 4, name: "state", k: "state" },
  { off: 5, name: "prio", k: "prio" },
  { off: 6, name: "base_prio", k: "bprio" },
  { off: 8, name: "wake_tick", k: "wake" },
  { off: 12, name: "next", k: "next" },
  { off: 16, name: "stack_base", k: "sbase" },
  { off: 20, name: "stack_words", k: "swords" },
  { off: 24, name: "name", k: "nm" },
];

export const TCB_META = {
  A: { label: "tcb_a", addr: 0x20000048, cls: "tcb-a" },
  B: { label: "tcb_b", addr: 0x20000064, cls: "tcb-b" },
} as const;

export function tcbValues(k: ThreadKey, step: number, s: Step): Record<string, string> {
  if (k === "A") {
    return {
      sp: step >= 6 ? hex(0x20000760) : hex(0x20000738) + " stale",
      state: s.sa,
      prio: "3",
      bprio: "3",
      wake: hex(0),
      next: hex(0),
      sbase: hex(0x20000400),
      swords: "256",
      nm: '"blink"',
    };
  }
  return {
    sp: hex(0x20000b60) + (step >= 11 ? " stale" : ""),
    state: s.sb,
    prio: "2",
    bprio: "2",
    wake: step >= 2 ? hex(0) : hex(0x000004d2),
    next: hex(0),
    sbase: hex(0x20000800),
    swords: "256",
    nm: '"uart"',
  };
}

/* ================= the twelve steps ================= */
export const STEPS: Step[] = [
  {
    tag: "run A",
    name: "thread A running",
    who: "THREAD MODE",
    whoDetail: "blink, prio 3",
    mode: "thread",
    spsel: "psp",
    cur: "A",
    sa: "T_RUNNING",
    sb: "T_SLEEPING",
    bitmap: 0x11000000,
    mem: ["text", "stack_a"],
    asm: [],
    text:
      "<b>blink</b> is on the CPU. CONTROL.SPSEL = 1, so SP means PSP &mdash; the thread runs on its own 1 K stack in SRAM1, while the kernel's MSP sits untouched at the top of SRAM1. tcb_a.sp is <em>stale</em> right now: the live pointer is in the PSP register, and the TCB copy only becomes valid again once PendSV saves it.",
  },
  {
    tag: "IRQ",
    name: "SysTick exception entry",
    who: "HARDWARE",
    whoDetail: "exception entry",
    hw: true,
    mode: "handler",
    spsel: "msp",
    cur: "A",
    sa: "T_RUNNING",
    sb: "T_SLEEPING",
    bitmap: 0x11000000,
    mem: ["isr_vector", "stack_a"],
    asm: [],
    regs: { psp: 0x20000780, lr: 0xfffffffd, pc: 0x080001f0, xpsr: 0x2100000f },
    text:
      "SysTick fires. The core pushes eight words &mdash; <code>xPSR, PC, LR, r12, r3, r2, r1, r0</code> &mdash; onto thread A's PSP, drops PSP by 32 to 0x20000780, loads LR with EXC_RETURN <code>0xFFFFFFFD</code> and enters handler mode on MSP. r4&ndash;r11 are <em>not</em> stacked: AAPCS calls them callee-saved, so the hardware leaves them to whoever wants them.",
  },
  {
    tag: "pend",
    name: "tick, then pend PendSV",
    who: "SYSTICK_HANDLER",
    whoDetail: "handler mode, MSP",
    mode: "handler",
    spsel: "msp",
    cur: "A",
    sa: "T_RUNNING",
    sb: "T_READY",
    bitmap: 0x31000000,
    mem: ["g_tick", "tcb_b", "g_bitmap", "g_ready"],
    asm: [],
    regs: { icsr: 0x1000000f, msp: 0x20013fe0 },
    text:
      "<code>g_tick++</code>. uart's sleep has expired, so the tick moves it off the wake list onto <code>ready[2]</code> and sets bit 29 of <code>ready_bitmap</code>. Prio 2 outranks the running prio 3, so the handler calls <code>port_pend_switch()</code>: ICSR bit 28, then <b>DSB and ISB</b>. Nothing switches yet &mdash; PendSV is the lowest-priority exception and cannot preempt SysTick.",
  },
  {
    tag: "chain",
    name: "tail-chain into PendSV",
    who: "HARDWARE",
    whoDetail: "tail-chaining",
    hw: true,
    mode: "handler",
    spsel: "msp",
    cur: "A",
    sa: "T_RUNNING",
    sb: "T_READY",
    bitmap: 0x31000000,
    mem: ["text"],
    asm: [0],
    regs: { icsr: 0x0000000e, xpsr: 0x2100000e, pc: 0x08000210, msp: 0x20014000 },
    text:
      "SysTick_Handler returns while PendSV is pending, so the core <b>tail-chains</b>: it does not unstack and re-stack, it just swaps the active exception. A's frame stays exactly where SysTick put it. PENDSVSET clears and VECTACTIVE becomes 14.",
  },
  {
    tag: "mrs",
    name: "mrs r0, psp",
    who: "PENDSV_HANDLER",
    whoDetail: "switch.S",
    mode: "handler",
    spsel: "msp",
    cur: "A",
    sa: "T_RUNNING",
    sb: "T_READY",
    bitmap: 0x31000000,
    mem: ["stack_a"],
    asm: [1, 2],
    regs: { r0: 0x20000780 },
    text:
      "Read the interrupted thread's stack pointer. PSP is a banked register &mdash; the handler is running on MSP &mdash; so it has to be moved into a general register before anything can be stored through it.",
  },
  {
    tag: "push",
    name: "stmdb r0!, {r4-r11}",
    who: "PENDSV_HANDLER",
    whoDetail: "switch.S",
    mode: "handler",
    spsel: "msp",
    cur: "A",
    sa: "T_RUNNING",
    sb: "T_READY",
    bitmap: 0x31000000,
    mem: ["stack_a"],
    asm: [3],
    regs: { r0: 0x20000760 },
    text:
      "Push the eight registers the hardware did not. Store-multiple-decrement-before writes r4 at the lowest address and r11 at the highest, then writes r0 back: 0x20000780 &minus; 32 = 0x20000760. Thread A's full 16-word context now lives in thread A's own stack &mdash; nowhere else.",
  },
  {
    tag: "save sp",
    name: "str r0, [r2]",
    who: "PENDSV_HANDLER",
    whoDetail: "switch.S",
    mode: "handler",
    spsel: "msp",
    cur: "A",
    sa: "T_RUNNING",
    sb: "T_READY",
    bitmap: 0x31000000,
    mem: ["g_current", "tcb_a"],
    asm: [4, 5, 6],
    regs: { r3: 0x20000000, r2: 0x20000048 },
    text:
      "<code>g_current</code> still points at tcb_a. Store the new stack pointer into word 0 of that TCB &mdash; <b>no displacement</b>, because <code>sp</code> is field 0. This one word is the whole of what switch.S writes into kernel memory, and the reason the assembler never needs to know what a <code>tcb_t</code> looks like.",
  },
  {
    tag: "pick",
    name: "sched_pick()",
    who: "SCHED.C",
    whoDetail: "called from PendSV",
    mode: "handler",
    spsel: "msp",
    cur: "B",
    sa: "T_READY",
    sb: "T_RUNNING",
    bitmap: 0x31000000,
    pick: 29,
    mem: ["g_current", "tcb_a", "tcb_b", "msp_stack"],
    asm: [7, 8, 9, 10],
    regs: { r0: 0x20000064, r1: 0x00000002, r2: 0x20000064, r3: 0x20000000, r12: 0x00000000 },
    text:
      "<code>31 &minus; CLZ(0x31000000) = 29</code> &rarr; prio 2 &rarr; <b>uart</b>, in constant time whatever the thread count. <code>g_current</code> becomes &amp;tcb_b, A drops back to T_READY, B becomes T_RUNNING. Note the <code>push {r3, lr}</code> around the call: LR is holding EXC_RETURN, and a <code>bl</code> would destroy it.",
  },
  {
    tag: "ldr sp",
    name: "ldr r0, [r2]",
    who: "PENDSV_HANDLER",
    whoDetail: "switch.S",
    mode: "handler",
    spsel: "msp",
    cur: "B",
    sa: "T_READY",
    sb: "T_RUNNING",
    bitmap: 0x31000000,
    mem: ["tcb_b", "stack_b"],
    asm: [11],
    regs: { r0: 0x20000b60 },
    text:
      "Load the incoming thread's saved sp out of word 0 of tcb_b: <code>0x20000B60</code>. That value was written by this same instruction sequence the last time uart was switched out &mdash; or, if uart had never run, by <code>port_stack_init()</code>. The switch cannot tell the difference, which is the point.",
  },
  {
    tag: "pop",
    name: "ldmia r0!, {r4-r11}",
    who: "PENDSV_HANDLER",
    whoDetail: "switch.S",
    mode: "handler",
    spsel: "msp",
    cur: "B",
    sa: "T_READY",
    sb: "T_RUNNING",
    bitmap: 0x31000000,
    mem: ["stack_b"],
    asm: [12],
    regs: {
      r4: 0x0000000d,
      r5: 0x08000510,
      r6: 0x00000010,
      r7: 0x20000064,
      r8: 0x00000000,
      r9: 0x40008000,
      r10: 0x00000000,
      r11: 0x00000001,
      r0: 0x20000b80,
    },
    text:
      "Pop uart's callee-saved registers straight into the CPU. r0 walks up to <code>0x20000B80</code> &mdash; the base of B's hardware frame, which is exactly the value PSP must hold for the exception return to unstack the right eight words.",
  },
  {
    tag: "msr",
    name: "msr psp, r0",
    who: "PENDSV_HANDLER",
    whoDetail: "switch.S",
    mode: "handler",
    spsel: "msp",
    cur: "B",
    sa: "T_READY",
    sb: "T_RUNNING",
    bitmap: 0x31000000,
    mem: ["stack_b"],
    asm: [13],
    regs: { psp: 0x20000b80 },
    text:
      "Write the process stack pointer back. From here the switch is committed: whatever PSP points at is what the next exception return will unstack into the CPU.",
  },
  {
    tag: "bx lr",
    name: "bx lr — EXC_RETURN",
    who: "HARDWARE",
    whoDetail: "exception return",
    hw: true,
    mode: "thread",
    spsel: "psp",
    cur: "B",
    sa: "T_READY",
    sb: "T_RUNNING",
    bitmap: 0x31000000,
    mem: ["stack_b"],
    asm: [14],
    regs: {
      r0: 0x40008000,
      r1: 0x00000048,
      r2: 0x00000000,
      r3: 0x000000c0,
      r12: 0x00000000,
      lr: 0x0800031d,
      pc: 0x08000348,
      xpsr: 0x01000000,
      psp: 0x20000ba0,
      icsr: 0x00000000,
    },
    text:
      "LR still holds <code>0xFFFFFFFD</code>: return to thread mode, resume on PSP, no floating-point frame. It is the only EXC_RETURN this kernel ever uses &mdash; the FPU is off in v1, which is what lets one <code>switch.S</code> serve M3, M4 and M7. The hardware pops eight words, PSP rises to 0x20000BA0, and PC lands back inside <code>uart_thread</code>.",
  },
  {
    tag: "run B",
    name: "thread B running",
    who: "THREAD MODE",
    whoDetail: "uart, prio 2",
    mode: "thread",
    spsel: "psp",
    cur: "B",
    sa: "T_READY",
    sb: "T_RUNNING",
    bitmap: 0x31000000,
    mem: ["text", "stack_b"],
    asm: [],
    regs: { pc: 0x0800034c },
    text:
      "uart is on the CPU and has no idea it was ever off it. The bill: eight words stacked by hardware, eight by switch.S, one word written into each TCB, and a scheduler pick that is a CLZ. <code>yield()</code>, <code>sleep()</code>, a blocking take and preemption all arrive here by the same path &mdash; there is no second, faster switch.",
  },
];

/* absolute register state per step, folded from the deltas above */
export const REG_STATES: RegState[] = (() => {
  const out: RegState[] = [];
  let cur = BASE_REGS;
  for (const s of STEPS) {
    cur = { ...cur, ...(s.regs ?? {}) };
    out.push(cur);
  }
  return out;
})();

/* where PSP and the saved tcb.sp point, per step, per stack */
export function pspFor(k: ThreadKey, step: number): number | null {
  if (k === "A") {
    if (step === 0) return 0x200007a0;
    if (step >= 1 && step <= 9) return 0x20000780;
    return null;
  }
  if (step === 10) return 0x20000b80;
  if (step >= 11) return 0x20000ba0;
  return null;
}

export function savedSpFor(k: ThreadKey, step: number): number | null {
  if (k === "A") return step >= 6 ? 0x20000760 : null;
  return step <= 8 ? 0x20000b60 : null;
}

/* which frames are live in a stack at a given step */
export function wordClass(k: ThreadKey, kind: StackWord["kind"], step: number): string {
  const bounds =
    k === "A"
      ? { hwFrom: 1, hwTo: 99, swFrom: 5, swTo: 99 }
      : { hwFrom: -1, hwTo: 10, swFrom: -1, swTo: 8 };
  if (kind === "hw") {
    if (step < bounds.hwFrom) return "row pending";
    if (step > bounds.hwTo) return "row hwf gone";
    return "row hwf" + (step === bounds.hwFrom ? " fresh" : "");
  }
  if (kind === "sw") {
    const tint = k === "A" ? "swa" : "swb";
    if (step < bounds.swFrom) return "row pending";
    if (step > bounds.swTo) return `row ${tint} gone`;
    return `row ${tint}` + (step === bounds.swFrom ? " fresh" : "");
  }
  if (kind === "fill") return "row pending";
  return "row";
}

/* ---------------------------------------------------------------------------
 * Frames, pointers and flights — what the presentation layer needs to animate.
 * ------------------------------------------------------------------------- */

export type FrameKind = "locals" | "hw" | "sw" | "fill";
export type FrameState = "waiting" | "live" | "spent";

/* every stack in this demo is laid out the same way: two words of the thread's
   own locals, the eight the hardware stacks, the eight switch.S stacks, then
   untouched fill */
export function framesOf(k: ThreadKey) {
  const w = k === "A" ? A_WORDS : B_WORDS;
  return { locals: w.slice(0, 2), hw: w.slice(2, 10), sw: w.slice(10, 18), fill: w.slice(18) };
}

export function frameState(k: ThreadKey, kind: "hw" | "sw", step: number): FrameState {
  if (k === "A") {
    const born = kind === "hw" ? 1 : 5;
    return step < born ? "waiting" : "live";
  }
  const dies = kind === "hw" ? 11 : 9;
  return step >= dies ? "spent" : "live";
}

/* node keys the flight layer resolves to on-screen elements */
export const regKey = (r: string) => `reg:${r}`;
export const wordKey = (k: ThreadKey, addr: number) => `word:${k}:${addr}`;
export const tcbKey = (k: ThreadKey, field: string) => `tcb:${k}:${field}`;

export interface Flight {
  from: string;
  to: string;
  text: string;
  hue: "hw" | "a" | "b";
}

/* the eight hardware-stacked words, in the order the core writes them */
const HW_ORDER = ["r0", "r1", "r2", "r3", "r12", "lr", "pc", "xpsr"];
const SW_ORDER = ["r4", "r5", "r6", "r7", "r8", "r9", "r10", "r11"];

function pushFlights(k: ThreadKey, kind: "hw" | "sw", hue: Flight["hue"]): Flight[] {
  const f = framesOf(k)[kind];
  const order = kind === "hw" ? HW_ORDER : SW_ORDER;
  /* the word list runs high address first; the register order runs low first */
  const low = [...f].reverse();
  return order.map((r, i) => ({
    from: regKey(r),
    to: wordKey(k, low[i].addr),
    text: hex(low[i].val),
    hue,
  }));
}

function popFlights(k: ThreadKey, kind: "hw" | "sw", hue: Flight["hue"]): Flight[] {
  return pushFlights(k, kind, hue).map((fl) => ({ ...fl, from: fl.to, to: fl.from }));
}

export const FLIGHTS: Record<number, Flight[]> = {
  1: pushFlights("A", "hw", "hw"),
  5: pushFlights("A", "sw", "a"),
  6: [{ from: regKey("r0"), to: tcbKey("A", "sp"), text: hex(0x20000760), hue: "a" }],
  8: [{ from: tcbKey("B", "sp"), to: regKey("r0"), text: hex(0x20000b60), hue: "b" }],
  9: popFlights("B", "sw", "b"),
  10: [{ from: regKey("r0"), to: regKey("psp"), text: hex(0x20000b80), hue: "b" }],
  11: popFlights("B", "hw", "hw"),
};

/* ---------------------------------------------------------------------------
 * The memory band: full regions to scale, plus a zoom into the first 4 K of
 * SRAM1, which is where every object the switch touches actually sits.
 * ------------------------------------------------------------------------- */
/* which regions and objects the current step reaches into */
export function touched(mem: string[]): { region: Region; sections: Section[] }[] {
  return REGIONS.map((r) => ({
    region: r,
    sections: r.sections.filter((s) => mem.includes(s.id)),
  })).filter((t) => t.sections.length > 0);
}


/* ---------------------------------------------------------------------------
 * The memory map proper.
 *
 * Drawn on a broken scale: every object gets a readable block whatever its
 * size, and the empty space between them collapses into a labelled break. A
 * four-byte global and a four-kilobyte stack are both legible, and the run of
 * free memory between them still states how much it really is.
 * ------------------------------------------------------------------------- */
export interface MapBlock {
  key: string;
  kind: "obj" | "gap";
  id?: string;
  name?: string;
  from: number;
  to: number;
  color?: string;
  plan?: boolean;
}

/* high address first, the way a memory map is drawn and the way the stacks
   on this page are already read */
export function mapBlocks(r: Region): MapBlock[] {
  const out: MapBlock[] = [];
  const sorted = [...r.sections].filter((s) => s.size > 0).sort((a, b) => a.addr - b.addr);
  let cursor = r.origin;
  sorted.forEach((s, i) => {
    if (s.addr > cursor) out.push({ key: `gap${i}`, kind: "gap", from: cursor, to: s.addr });
    out.push({
      key: s.id,
      kind: "obj",
      id: s.id,
      name: s.name,
      from: s.addr,
      to: s.addr + s.size,
      color: s.c,
      plan: s.plan,
    });
    cursor = Math.max(cursor, s.addr + s.size);
  });
  const top = r.origin + r.len;
  if (cursor < top) out.push({ key: "gapTop", kind: "gap", from: cursor, to: top });
  return out.reverse();
}

/* size still shows through, but compressed hard so nothing becomes invisible */
export function blockHeight(size: number): number {
  if (size <= 0) return 28;
  return Math.round(28 + Math.min(34, Math.log2(size / 4 + 1) * 4.2));
}

/* ---------------------------------------------------------------------------
 * Reading aids for the register file, the stacks and the timeline.
 * ------------------------------------------------------------------------- */

/* a 32-bit word means nothing on its own — say what it points at */
export type ValKind = "flash" | "sram" | "periph" | "core" | "excret" | "int" | "zero";

export function valueKind(v: number): { kind: ValKind; label: string } {
  const u = v >>> 0;
  if (u === 0) return { kind: "zero", label: "—" };
  if (u >= 0xfffffff0) return { kind: "excret", label: "EXC_RET" };
  if (u >= 0xe0000000) return { kind: "core", label: "core" };
  if (u >= 0x40000000 && u < 0x60000000) return { kind: "periph", label: "periph" };
  if (u >= 0x20000000 && u < 0x20018000) return { kind: "sram", label: "SRAM" };
  if (u >= 0x10000000 && u < 0x10008000) return { kind: "sram", label: "CCM" };
  if (u >= 0x08000000 && u < 0x08080000) return { kind: "flash", label: "flash" };
  if (u < 0x10000) return { kind: "int", label: String(u) };
  return { kind: "int", label: "" };
}

/* registers whose value is an address or a number; the status words are
   decoded bit by bit instead */
export const TYPED_REGS = new Set([
  "r0", "r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8", "r9", "r10", "r11", "r12",
  "msp", "psp", "lr", "pc",
]);

/* how far down each stack is actually in use — this is the logical extent of
   the frames, which moves at the push, not when the PSP register is written */
export function stackSp(k: ThreadKey, step: number): number {
  if (k === "A") {
    if (step === 0) return 0x200007a0;
    if (step < 5) return 0x20000780;
    return 0x20000760;
  }
  if (step <= 8) return 0x20000b60;
  if (step <= 10) return 0x20000b80;
  return 0x20000ba0;
}

export function stackUse(k: ThreadKey, step: number) {
  const meta = STACK_META[k];
  const used = (meta.top - stackSp(k, step)) / 4;
  const total = (meta.top - meta.base) / 4;
  return { used, total, pct: (used / total) * 100 };
}

/* which stack the PSP register is aimed at, and how far it just moved */
export function pspOwner(step: number): ThreadKey | null {
  if (pspFor("A", step) !== null) return "A";
  if (pspFor("B", step) !== null) return "B";
  return null;
}

export function pspDelta(step: number): number | null {
  if (step <= 0) return null;
  const a = pspOwner(step);
  const b = pspOwner(step - 1);
  if (!a || !b || a !== b) return null;
  const now = pspFor(a, step);
  const before = pspFor(b, step - 1);
  if (now === null || before === null || now === before) return null;
  return now - before;
}

/* the TCB as a layout rather than a list: seven words, one of which is four
   packed bytes */
export interface TcbCell {
  k: string;
  name: string;
  bytes: number;
}
export const TCB_WORDS: { off: number; cells: TcbCell[] }[] = [
  { off: 0, cells: [{ k: "sp", name: "sp", bytes: 4 }] },
  {
    off: 4,
    cells: [
      { k: "state", name: "state", bytes: 1 },
      { k: "prio", name: "prio", bytes: 1 },
      { k: "bprio", name: "base_prio", bytes: 1 },
      { k: "pad", name: "pad", bytes: 1 },
    ],
  },
  { off: 8, cells: [{ k: "wake", name: "wake_tick", bytes: 4 }] },
  { off: 12, cells: [{ k: "next", name: "next", bytes: 4 }] },
  { off: 16, cells: [{ k: "sbase", name: "stack_base", bytes: 4 }] },
  { off: 20, cells: [{ k: "swords", name: "stack_words", bytes: 4 }] },
  { off: 24, cells: [{ k: "nm", name: "name", bytes: 4 }] },
];

/* contiguous runs of steps that share a property, for the timeline lanes */
export function runsOf<T>(pick: (s: Step) => T): { from: number; to: number; value: T }[] {
  const out: { from: number; to: number; value: T }[] = [];
  STEPS.forEach((s, i) => {
    const v = pick(s);
    const last = out[out.length - 1];
    if (last && last.value === v) last.to = i;
    else out.push({ from: i, to: i, value: v });
  });
  return out;
}
