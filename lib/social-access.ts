import { userHasApp } from "@/lib/apps";
import type { PublicUser } from "@/lib/db";

/** Comments and Instagram/Messenger chats are handled by the whole team: everyone with the CRM sees them */
export const canSeeAll = (u: PublicUser) => userHasApp(u, "crm");
