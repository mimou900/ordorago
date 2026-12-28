export interface Question {
  id: string;
  q: string;
  a: string;
}

/** Questions with their answers in view: on the inner pages, and what search engines are told. */
export function QuestionList({ items }: { items: readonly Question[] }) {
  return (
    <div className="flex flex-col gap-8">
      {items.map(({ id, q, a }) => (
        <section key={id} aria-labelledby={`q-${id}`}>
          <h3 id={`q-${id}`} className="m-0 mb-2 font-display text-[20px] font-bold">
            {q}
          </h3>
          <p className="m-0 max-w-[64ch] text-[17px] leading-relaxed text-text-on-ink-card">{a}</p>
        </section>
      ))}
    </div>
  );
}
