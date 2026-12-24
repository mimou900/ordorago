// Six boxes over one real field: the phone's keyboard can offer the code from an email, and a
// pasted "123 456" still works. Styles: night.css (.digits).
import type { InputHTMLAttributes, Ref } from "react";

export const CODE_LENGTH = 6;

/** Keeps the digits of what was typed or pasted, up to the code's length. */
export const codeDigits = (value: string) => value.replace(/\D/g, "").slice(0, CODE_LENGTH);

export function Digits({
  value,
  onDigits,
  inputRef,
  ...input
}: {
  value: string;
  onDigits: (digits: string) => void;
  inputRef?: Ref<HTMLInputElement>;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <div className="digits" dir="ltr">
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        {...input}
        ref={inputRef}
        value={value}
        onChange={(e) => onDigits(codeDigits(e.target.value))}
      />
      {Array.from({ length: CODE_LENGTH }, (_, i) => (
        <b
          key={i}
          aria-hidden="true"
          data-filled={value[i] ? "" : undefined}
          data-now={i === Math.min(value.length, CODE_LENGTH - 1) ? "" : undefined}
        >
          {value[i]}
        </b>
      ))}
    </div>
  );
}
