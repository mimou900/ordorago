// The ORDORAGO wordmark. Its three O's double as a tracker (docs/design.md): a ring, a
// filled Pearl dot, or lime, which only ever means "ready" (CLAUDE.md rule 8).

export type O = "ring" | "done" | "ready";

const oClass: Record<O, string> = {
  ring: "border-pearl",
  done: "border-pearl bg-pearl",
  ready: "border-signal-lime bg-signal-lime shadow-[0_0_0.24em_rgb(200_240_49/0.4)]",
};

export function Wordmark({
  os = ["ring", "ring", "ready"],
  label,
  size = "sm",
}: {
  os?: [O, O, O];
  /** Accessible name; describes progress when the wordmark is used as a tracker. */
  label: string;
  size?: "sm" | "card" | "lg" | "giant";
}) {
  const o = (state: O, key: string) => (
    <span
      key={key}
      aria-hidden="true"
      data-o={state}
      className={`mx-[0.035em] inline-block size-[0.72em] rounded-full border-[0.115em] first:ms-0 ${oClass[state]}`}
    />
  );
  return (
    <span
      role="img"
      aria-label={label}
      dir="ltr"
      className={`inline-flex items-baseline font-display font-bold leading-none tracking-[-0.01em] text-pearl ${size === "giant" ? "text-[clamp(44px,13.2vw,190px)]" : size === "lg" ? "text-[56px]" : size === "card" ? "text-[34px] lg:text-[46px]" : "text-[22px]"}`}
    >
      {o(os[0], "o1")}
      <span aria-hidden="true">RD</span>
      {o(os[1], "o2")}
      <span aria-hidden="true">RAG</span>
      {o(os[2], "o3")}
    </span>
  );
}
