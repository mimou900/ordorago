"use client";

// One order's own code (decision 63), big enough to turn the phone or tablet round to its
// customer when the counter is very busy. It leaves by itself once they scanned it.
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { outlineButton } from "./parts";

export function CodeDialog({
  number,
  src,
  onClose,
}: {
  number: string;
  src: string;
  onClose(): void;
}) {
  const t = useTranslations("staff.scan");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal?.();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="code-title" className="staff-code" onClose={onClose}>
      <h2 id="code-title">{number}</h2>
      <img src={src} width={320} height={320} alt={t("codeAlt", { number })} />
      <p>{t("turn")}</p>
      <button type="button" className={outlineButton} onClick={onClose}>
        {t("done")}
      </button>
    </dialog>
  );
}
