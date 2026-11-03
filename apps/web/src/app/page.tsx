import { redirect } from "next/navigation";

// The owner area decides where a signed-in owner belongs; everyone else lands on sign-in
export default function Home() {
  redirect("/owner");
}
