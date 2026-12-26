import { redirect } from "next/navigation";
import GenieApp from "@/components/GenieApp";
import { currentUser, getProfile } from "@/lib/auth";
import { loadChat } from "@/lib/genie";
import { fit } from "@/lib/search";
import { latestOrder, viewCart } from "@/lib/shop";

export default async function GeniePage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const profile = await getProfile(user);
  if (!profile.ready) redirect("/preferences");
  const [chat, cart, order] = await Promise.all([loadChat(user), viewCart(user), latestOrder(user)]);
  const cuisines = fit(profile).cuisines.filter((c) => c.fits > 0).map((c) => c.name);
  return <GenieApp profile={profile} cuisines={cuisines} messages={chat.messages} cart={cart} order={order} />;
}
