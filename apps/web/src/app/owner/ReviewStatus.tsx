// Decision 49: a restaurant ORDORAGO could not check, still in front of its own shop (decision
// 62). No blame and one way forward; the reason is in our email, written by a person. While the
// check is pending, the setup guide shows it instead.
import { useTranslations } from "next-intl";
import type { Drawn } from "@/owner/look";
import { ShopPage } from "@/owner/ShopPage";
import { AccountMenu } from "./AccountMenu";

const SUPPORT_EMAIL = "support@ordorago.com";

export function ReviewStatus({ look, name }: { look: Drawn; name: string }) {
  const t = useTranslations("review");
  return (
    <ShopPage look={look} name={name} corner={<AccountMenu name={name} />}>
      <h1>{t("rejectedTitle")}</h1>
      <p className="m-0 text-[17px] text-text-secondary">{t("rejectedLede")}</p>
      <div className="shop-end">
        <a href={`mailto:${SUPPORT_EMAIL}`} className="shop-go">
          {t("write", { email: SUPPORT_EMAIL })}
        </a>
      </div>
    </ShopPage>
  );
}
