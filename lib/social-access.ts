import { seesAllLeads } from "@/lib/access";
import type { PublicUser } from "@/lib/db";

/** Comments are public and not tied to one owner yet: people who see every lead (admins, managers) handle them */
export const canSeeAll = (u: PublicUser) => seesAllLeads(u);
