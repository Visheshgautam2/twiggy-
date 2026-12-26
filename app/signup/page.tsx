import { redirect } from "next/navigation";
import SignupForm from "@/components/SignupForm";
import { currentUser } from "@/lib/auth";

export const metadata = { title: "Create an account | Genie by Twiggy" };

export default async function SignupPage() {
  if (await currentUser()) redirect("/preferences");
  return <SignupForm />;
}
