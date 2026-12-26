import type { ReactNode } from "react";

/** The whole card is the choice; the chosen one takes the shop's colour. */
export function Choice({
  name,
  checked,
  label,
  hint,
  badge,
  picture,
  onChoose,
  many = false,
}: {
  /** The radio group's name: one per question on the page. */
  name: string;
  /** On or off by itself, not one of a group. */
  many?: boolean;
  checked: boolean;
  label: string;
  hint: string;
  badge?: string;
  picture?: ReactNode;
  onChoose(): void;
}) {
  return (
    <label className="set-way">
      <input type={many ? "checkbox" : "radio"} name={name} checked={checked} onChange={onChoose} />
      <span>
        <b>{label}</b>
        <small>{hint}</small>
        {badge ? <span className="set-badge">{badge}</span> : null}
      </span>
      {picture}
    </label>
  );
}
