/** Ready-made emails to start from. [[Double brackets]] are for the business to fill in: an email can't be sent while one is left. */
import { ACCENT, designToBody, type Block, type Design } from "@/lib/email-blocks";

// Written without ids: they only have to be unique inside one email
type Draft = Block extends infer B ? (B extends Block ? Omit<B, "id"> : never) : never;
const make = (accent: string, blocks: Draft[]): string => designToBody({ accent, blocks: blocks.map((b, i) => ({ ...b, id: `b${i}` })) as Block[] } satisfies Design);
const h = (text: string, align: "left" | "center" = "left"): Draft => ({ type: "heading", text, align });
const t = (text: string, align: "left" | "center" = "left"): Draft => ({ type: "text", text, align });
const btn = (text: string, align: "left" | "center" = "left"): Draft => ({ type: "button", text, url: "", align });
const pic: Draft = { type: "image", src: "", alt: "", url: "" };
const line: Draft = { type: "divider" };

export const BLANK = make(ACCENT, [h("Hello {{first_name|there}},"), t(""), btn("Find out more"), t("Thanks,\n[[Your name]]")]);

export type Ready = { id: string; name: string; about: string; subject: string; body: string };
export const READY: Ready[] = [
  { id: "offer", name: "Offer", about: "A discount with an end date and two products", subject: "{{first_name|Hi}}, [[20% off]] until [[date]]", body: make("#dc2626", [
    pic, h("[[20% off]] until [[date]]", "center"),
    t("Hi {{first_name|there}},\n\nFrom today until **[[date]]**, you get [[20% off]] on [[what the offer covers]]. [[How to claim it, such as a code or showing this email.]]"),
    btn("See the offer", "center"),
    { type: "products", items: [{ image: "", title: "[[Product 1]]", text: "[[Price and one line about it]]", button: "View", url: "" }, { image: "", title: "[[Product 2]]", text: "[[Price and one line about it]]", button: "View", url: "" }] },
    t("Questions? Just reply to this email."),
  ]) },
  { id: "newsletter", name: "Newsletter", about: "What's new this month, in three short parts", subject: "What's new at [[your business]] this month", body: make("#4f46e5", [
    h("What's new this month"), t("Hi {{first_name|there}},\n\nHere's what has been happening at [[your business]]."), pic,
    h("[[First story]]"), t("[[Two or three sentences about it.]]"), btn("Read more"), line,
    h("[[Second story]]"), t("[[Two or three sentences about it.]]"), line,
    h("[[A tip customers can use]]"), t("[[Something useful in two or three sentences.]]"),
    t("Thanks for reading,\n[[Your name]]"),
  ]) },
  { id: "festival", name: "Festival greeting", about: "A warm wish for Diwali, Eid, Christmas or New Year", subject: "Happy [[festival]], {{first_name|friend}}", body: make("#b45309", [
    pic, h("Happy [[festival]]!", "center"),
    t("Dear {{first_name|friend}},\n\nFrom all of us at [[your business]], we wish you and your family a happy and healthy [[festival]].\n\nThank you for your trust this year.", "center"),
    t("Our holiday hours: [[days and times]]", "center"), t("Warm wishes,\n[[Your name]]", "center"),
  ]) },
  { id: "winback", name: "Win back", about: "For customers you haven't heard from in a while", subject: "It's been a while, {{first_name|friend}}", body: make("#0f766e", [
    h("It's been a while"),
    t("Hi {{first_name|there}},\n\nWe haven't seen you at [[your business]] for some time, and we'd like to have you back.\n\nSince your last visit: [[what's new or better now]]."),
    btn("Come and see"), t("Was something not right last time? Reply and tell us. A person reads every reply.\n\n[[Your name]]"),
  ]) },
  { id: "event", name: "Event invite", about: "Date, place and a button to book a seat", subject: "You're invited: [[event]] on [[date]]", body: make("#7c3aed", [
    pic, h("You're invited: [[event]]"), t("Hi {{first_name|there}},\n\n[[One or two sentences on what it is and why it's worth coming.]]"),
    t("**When:** [[day, date and time]]\n**Where:** [[address or online link]]\n**Cost:** [[free or the price]]"),
    btn("Save my seat"), t("Can't make it? Reply and we'll tell you about the next one."),
  ]) },
  { id: "review", name: "Review request", about: "Ask a recent customer how it went", subject: "How did we do, {{first_name|there}}?", body: make("#2563eb", [
    h("How did we do?"), t("Hi {{first_name|there}},\n\nThank you for choosing [[your business]]. Would you take a minute to tell others how it went? It helps people nearby find us."),
    btn("Write a review"), t("If something wasn't right, please reply to this email so we can fix it.\n\nThank you,\n[[Your name]]"),
  ]) },
];
