import { redirect } from "next/navigation";
import PreferencesForm from "@/components/PreferencesForm";
import { currentUser, getProfile } from "@/lib/auth";
import { CITIES } from "@/lib/catalog";
import { fit } from "@/lib/search";

export const metadata = { title: "Preferences | Genie by Twiggy" };

export default async function PreferencesPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const profile = await getProfile(user);
  return <PreferencesForm profile={profile} cities={CITIES} firstFit={fit(profile)} />;
}
