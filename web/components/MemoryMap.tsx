"use client";

import {
  REGIONS,
  blockHeight,
  hex,
  mapBlocks,
  sizeLabel,
  type MapBlock,
  type Region,
} from "@/lib/data";

/* Four address spaces, each drawn high address first. Object blocks are sized
   on a compressed scale so a four-byte global is still readable next to a four
   kilobyte stack; the empty runs between them collapse into a break that states
   how much memory it really stands for. A block the current step touches lifts
   off the column and opens to show its exact extent. */

function Block({ b, hit }: { b: MapBlock; hit: boolean }) {
  const size = b.to - b.from;

  if (b.kind === "gap") {
    return (
      <div className="mrow">
        <span className="maddr" />
        <div className="mbreak">
          <span>{sizeLabel(size)} free</span>
        </div>
      </div>
    );
  }

  return (
    <div className="mrow">
      <span className="maddr">{hex(b.from)}</span>
      <div
        id={"mem-" + b.id}
        className={"mblock" + (hit ? " hit" : "")}
        style={{ minHeight: blockHeight(size), ["--bc" as string]: b.color }}
      >
        <div className="mline">
          <span className="mname">{b.name}</span>
          {b.plan && <span className="mplan">plan</span>}
          <span className="msize">{sizeLabel(size)}</span>
        </div>
        <div className="mdetail">
          <span>
            {hex(b.from)} – {hex(b.to - 1)}
          </span>
          <span>
            {size % 4 === 0
              ? `${size / 4} word${size === 4 ? "" : "s"}`
              : `${size} bytes`}
          </span>
        </div>
      </div>
    </div>
  );
}

function Column({ r, lit }: { r: Region; lit: string[] }) {
  const blocks = mapBlocks(r);
  const used = r.sections.reduce((a, s) => a + s.size, 0);
  const active = r.sections.some((s) => lit.includes(s.id));

  return (
    <div className={"mcol" + (active ? " active" : "")}>
      <div className="mhead">
        <span className="mswatch" style={{ background: r.color }} />
        <b>{r.name}</b>
        <span className="mattr">{r.attr}</span>
        <span className="msub">
          {sizeLabel(r.len)} · {used ? `${sizeLabel(used)} used` : "unused in v1"}
        </span>
      </div>

      <div className="mtop">{hex(r.origin + r.len)}</div>
      <div className="mstack">
        {blocks.length === 0 ? (
          <div className="mrow">
            <span className="maddr" />
            <div className="mbreak">
              <span>{sizeLabel(r.len)} free</span>
            </div>
          </div>
        ) : (
          blocks.map((b) => <Block key={b.key} b={b} hit={!!b.id && lit.includes(b.id)} />)
        )}
      </div>
      <div className="mbase">{hex(r.origin)}</div>
    </div>
  );
}

export default function MemoryMap({ lit }: { lit: string[] }) {
  return (
    <section className="band">
      <div className="bandhead">
        <h2>Where it all lives</h2>
        <p>
          Four address spaces, high address at the top. Blocks are drawn on a compressed scale so
          every object is readable — the breaks between them carry the real size of the empty
          space. Whatever the current step reaches into lifts off the column.
        </p>
      </div>

      <div className="bandkey">
        <span>
          <i style={{ background: "var(--flash)" }} />
          flash
        </span>
        <span>
          <i style={{ background: "var(--ink3)" }} />
          kernel objects
        </span>
        <span>
          <i style={{ background: "var(--ta)" }} />
          thread A
        </span>
        <span>
          <i style={{ background: "var(--tb)" }} />
          thread B and the MSP stack
        </span>
        <span>
          <i style={{ background: "var(--amber)" }} />
          crash record
        </span>
        <span>
          <i className="out" />
          touched this step
        </span>
      </div>

      <div className="mapgrid">
        {REGIONS.map((r) => (
          <Column key={r.id} r={r} lit={lit} />
        ))}
      </div>

      <p className="mapnote">
        Not to scale between blocks — a proportional drawing of 512 K of flash would render{" "}
        <span className="mono">.rodata</span> a tenth of a pixel tall. Sizes and addresses are
        exact; only the empty runs are compressed.
      </p>
    </section>
  );
}
