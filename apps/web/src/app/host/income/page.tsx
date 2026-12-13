import { redirect } from "next/navigation";

/** Income now lives on the combined Income & payments page. */
export default function HostIncomeRedirect() {
  redirect("/host/payments");
}
