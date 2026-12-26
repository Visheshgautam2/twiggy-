import { redirect } from "next/navigation";
import LoginForm from "@/components/LoginForm";
import { currentUser } from "@/lib/auth";

export const metadata = { title: "Log in | Genie by Twiggy" };

export default async function LoginPage() {
  if (await currentUser()) redirect("/preferences");
  return <LoginForm />;
}
