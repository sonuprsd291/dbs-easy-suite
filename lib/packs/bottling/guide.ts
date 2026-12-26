/** Private Label Plant pack: the "Getting started" checklists, one per plant role, in the order the work happens.
 *  No server imports, so the page can use it. `check` = a fact the server works out (ticks itself); none = the person ticks it. */
import { plural, up, type Terms } from "./terms";
import type { PlantRole } from "./roles";

export type GuideStep = { id: string; title: string; why: string; how: string[]; excel?: string; href: string; go: string; check?: string };
export type Guide = { role: PlantRole; title: string; sub: string; steps: GuideStep[] };

export const GUIDE_FACTS = ["plants", "lists", "brands", "suppliers", "team", "reorder", "grn", "myGrn", "order", "myOrder", "run", "myRun", "approved", "dispatch", "myDispatch"] as const;
export type GuideFact = (typeof GUIDE_FACTS)[number];

const P = "/inventory/plant";

export function guides(T: Terms): Guide[] {
  const U = up(T.units), Box = T.box, boxes = T.packs, Sleeves = plural(T.sleeve), caps = plural(T.cap).toLowerCase();
  const stock: GuideStep = { id: "stock", title: "Check stock any time", why: `Balances are worked out from every entry, so nobody types them. This replaces the balance columns you used to keep by hand.`,
    how: ["Open Plant stock.", `Raw material: ${Sleeves.toLowerCase()}, ${caps} and ${plural(Box).toLowerCase()} with what is free and what is low.`, `Finished goods: ${boxes} ready, by batch.`, "Stock movements: every entry with who made it. Tap a name to see only that item."],
    excel: "Live Material / Inventory sheets", href: `${P}/stock`, go: "Open Plant stock" };
  const mistake: GuideStep = { id: "mistake", title: "Fix a mistake", why: "Wrong number? Don't make a second entry to balance it. Edit the first one and stock corrects itself.",
    how: ["Open the entry in its list.", "Tap Edit, change the number, Save.", "You can edit your own entries for a short time after saving. After that, ask the Plant head.", "Every change is saved with the old and new value, so the owner can see who changed what."],
    href: P, go: "Open the plant" };

  return [
    { role: "owner", title: "Owner: set up the plant", sub: "Do these once, in order. Most of them replace a column of the old Master Data sheet.", steps: [
      { id: "plants", title: "Name your plants", why: "Every entry belongs to a plant. The short code goes into each batch number, so you can trace a box back to where it was made.",
        how: ["Open Plant setup → Plants.", "Give each plant a short code, e.g. PLA.", "Plants come from Inventory locations. Add a location there first if one is missing."],
        excel: "Plant name at the top of each sheet", href: `${P}/setup#plants`, go: "Open Plants", check: "plants" },
      { id: "lists", title: `Sizes, ${T.capType.toLowerCase()}s and ${plural(Box).toLowerCase()}`, why: "These are the choices staff pick from, so nobody types a size or a cap name by hand and nothing gets spelled two ways.",
        how: [`Open Plant setup → Sizes, caps and boxes.`, `Type your sizes, e.g. 250, 500, 1000.`, `Type your ${T.capType.toLowerCase()}s, e.g. Standard, Pull tab.`, `Type ${T.units} per ${T.pack}, the usual one first, e.g. 24, 12.`, "Save. If one plant works differently, pick it at the top and give it its own list."],
        excel: "Master Data sheet (size and cap columns)", href: `${P}/setup#lists`, go: "Open the lists", check: "lists" },
      { id: "brands", title: "Add your brands", why: `Each brand gets its own ${Sleeves.toLowerCase()} and ${plural(Box).toLowerCase()}. They are added to stock by themselves the first time you receive or use them.`,
        how: ["Open Plant setup → Brands.", "Type the brand name. Party is who you bill; leave it empty if it's the brand itself.", "Tap Add brand. Repeat for every brand."],
        excel: "Master Data sheet (brand list)", href: `${P}/setup#brands`, go: "Open Brands", check: "brands" },
      { id: "suppliers", title: "Add your suppliers", why: "Goods inward asks who sent the material. Add each supplier once and pick it from then on.",
        how: ["Open Inventory → Suppliers.", "Add each supplier you buy from: name and phone are enough."],
        excel: "Supplier column of the Stock Inward sheet", href: "/inventory/suppliers", go: "Open Suppliers", check: "suppliers" },
      { id: "team", title: "Add your team and give each a plant role", why: "Each person sees only their own work: the store keeper sees Goods inward, the supervisor sees Production entry, and so on.",
        how: ["Open Settings → Team and invite each person.", "Give them Inventory, and set their Inventory role: Store keeper, Production supervisor, Dispatch, Sales, Plant head…", "If you have more than one plant, choose their plants in Plant setup → People and plants.", "Tell each person to open Getting started: their own checklist is waiting."],
        excel: "Who used to fill in which sheet", href: "/settings/team", go: "Open Team", check: "team" },
      { id: "opening", title: "Opening stock", why: "Stock starts at 0. From today, every receipt, production and dispatch is counted. Old balances can be loaded from Excel later.",
        how: ["Nothing to type now.", "Start entering goods received from today.", "Tick this when you've agreed the start date with the team."],
        excel: "Today's balances in Live Material / Inventory", href: `${P}/stock`, go: "Open Plant stock" },
      { id: "reorder", title: "Set reorder levels", why: "Get a low-stock alert before a material runs out, instead of finding out on the line.",
        how: [`After the first goods receipt, open Plant setup → Stock items.`, "Tap Reorder level / supplier next to each item.", "Type the level that should raise an alert and pick the usual supplier. Save."],
        excel: "The colour you used to mark low stock", href: `${P}/setup#stock-items`, go: "Open Stock items", check: "reorder" },
      { id: "approve", title: "Approve production entries", why: "A supervisor's entry only moves stock once you or the Plant head approve it, so wrong numbers are caught first.",
        how: ["Open Production entry. Entries waiting show as Pending.", "Check the numbers and wastage, then tap Approve.", "Wrong? Tap Edit, fix it, then approve."],
        excel: "Checking the Production Sheet at the end of the day", href: `${P}/production`, go: "Open Production entry", check: "approved" },
      { id: "dashboard", title: "Read the plant in one look", why: "The dashboard shows today's output, what needs attention and what is running low. Reports give the same for any date range, with CSV download.",
        how: ["Open Plant dashboard every morning.", "Amber means look at it: low stock, high wastage or entries to approve.", "Use Plant reports for a week or month, and download CSV if you still want Excel."],
        excel: "Live Material and Inventory sheets", href: P, go: "Open the dashboard" },
    ] },
    { role: "head", title: "Plant head: run the plant day to day", sub: "Your daily routine. Setup is the owner's checklist; you can help with brands and plants.", steps: [
      { id: "dashboard", title: "Start the day on the dashboard", why: "Shows output, open orders, low stock and entries waiting for you.",
        how: ["Open Plant dashboard.", "Amber items need attention: low stock, high wastage, entries to approve."], excel: "Live Material sheet", href: P, go: "Open the dashboard" },
      { id: "approve", title: "Approve production entries", why: "Stock only moves once you approve, so mistakes are caught before they reach the balance.",
        how: ["Open Production entry. Pending entries are waiting.", "Check bottles, boxes and wastage, then tap Approve.", "Wrong? Tap Edit, fix it, then approve. Approved entries can still be edited by you; the change is recorded."],
        excel: "Checking the Production Sheet", href: `${P}/production`, go: "Open Production entry", check: "approved" },
      { id: "brands", title: "Add a new brand when an order needs one", why: `New brand = new ${Sleeves.toLowerCase()} and ${plural(Box).toLowerCase()}. Add the brand once; its materials appear on first use.`,
        how: ["Open Plant setup → Brands.", "Type the name and tap Add brand."], excel: "Master Data sheet", href: `${P}/setup#brands`, go: "Open Brands", check: "brands" },
      stock, { ...mistake, how: ["Open the entry in its list.", "Tap Edit, change the number, Save.", "You can edit approved entries and other people's entries; each change is recorded with the old and new value."] },
      { id: "reports", title: "Weekly and monthly reports", why: "Production, wastage, consumption and dispatch for any dates. Download CSV for Excel.",
        how: ["Open Plant reports.", "Pick the dates and the report tab.", "Tap CSV to download."], excel: "The monthly summary you made from the sheets", href: `${P}/reports`, go: "Open Plant reports" },
    ] },
    { role: "store", title: "Store keeper: goods inward", sub: "Every material that comes in the gate is entered here. That is what keeps stock right.", steps: [
      { id: "grn", title: "Enter goods received", why: "Stock goes up only when you enter it. Enter it the day it arrives, from the supplier's bill.",
        how: ["Open Goods inward and tap Goods receipt.", "Pick the supplier and type their invoice number.", `Add a line for each material: ${T.sleeve} (brand + size), ${T.cap} (${T.capType.toLowerCase()}), ${Box} (brand + size + ${T.units} per ${T.pack}).`, "Type Received. If some came damaged, type them in Rejected.", "Add a photo of the bill if you can, then Save."],
        excel: "Stock Inward sheet: one row per material", href: `${P}/inward`, go: "Open Goods inward", check: "myGrn" },
      { id: "new-box", title: `A new brand's ${Box.toLowerCase()} or ${T.sleeve.toLowerCase()} arrived`, why: "You don't need to create anything first. Pick the brand and size in the line, and the item is added to stock by itself.",
        how: ["In the line, pick the material type, then brand and size.", "If the brand isn't in the list, ask the owner or Plant head to add it in Plant setup → Brands."], excel: "Adding a new row in Stock Inward", href: `${P}/inward`, go: "Open Goods inward" },
      stock, mistake,
    ] },
    { role: "supervisor", title: "Production supervisor: production entry", sub: "One entry per run or shift. It replaces a row of the Production Sheet.", steps: [
      { id: "orders", title: "See what to make", why: "Sales orders show what each party wants, how much and by when.",
        how: ["Open Sales orders.", "Confirmed orders are waiting for production."], excel: "Production demand sheet", href: `${P}/orders`, go: "Open Sales orders" },
      { id: "run", title: "Enter a production run", why: `Uses up ${Sleeves.toLowerCase()}, ${caps} and ${plural(Box).toLowerCase()}, and adds finished ${boxes} to stock once approved.`,
        how: ["Open Production entry and tap Production entry.", `Pick the order, or brand, size, ${T.capType.toLowerCase()} and ${Box.toLowerCase()}.`, `Type ${U} ${T.filled} and ${up(boxes)} packed. Loose from last run fills in by itself.`, `Type testing and rejected ${T.units} if any.`, `Type wastage: ${T.sleeve}, ${T.cap} and ${Box}.`, "Save. The Plant head approves it."],
        excel: "Production Sheet: one row per run or shift", href: `${P}/production`, go: "Open Production entry", check: "myRun" },
      { id: "wastage", title: "Wastage is counted after the run", why: "Count damaged sleeves, caps and boxes at the end of the run and enter them. High wastage turns amber for the Plant head.",
        how: ["Count after the run, not during.", "Missed it? Edit the entry before it's approved."], excel: "Wastage columns of the Production Sheet", href: `${P}/production`, go: "Open Production entry" },
      mistake,
    ] },
    { role: "qc", title: "Quality control", sub: "Check each run before its stock can be dispatched.", steps: [
      { id: "qc", title: "Pass or fail a run", why: "Only passed runs can be dispatched.",
        how: ["Open Production entry.", "Open the run and mark it passed, or failed with the reason."], excel: "Your QC register", href: `${P}/production`, go: "Open Production entry", check: "run" },
      stock,
    ] },
    { role: "dispatch", title: "Dispatch: send goods out", sub: `Every ${T.pack} that leaves the gate is entered here, with the vehicle and driver.`, steps: [
      { id: "ready", title: "See what's ready to go", why: `Finished ${boxes} by product and batch, ready for dispatch.`,
        how: ["Open Plant stock → Finished goods."], excel: "Inventory sheet (finished goods)", href: `${P}/stock`, go: "Open Plant stock" },
      { id: "dispatch", title: "Enter a dispatch", why: `Finished stock goes down and the party gets a delivery challan. Oldest batches go out first.`,
        how: ["Open Dispatch and tap New dispatch.", "Pick the order.", `Type ${T.units}. It must be whole ${boxes} (e.g. 24, 48); the app shows how many ${boxes} that is.`, "Type damaged or replacement if any.", "Type vehicle, driver and delivery place. Save, then print the challan."],
        excel: "Stock Outward sheet", href: `${P}/dispatch`, go: "Open Dispatch", check: "myDispatch" },
      mistake,
    ] },
    { role: "sales", title: "Sales: orders", sub: "Every order from a party starts here. Production and dispatch work from it.", steps: [
      { id: "order", title: "Enter a sales order", why: "The plant sees what to make and by when, and the app checks there is enough material.",
        how: ["Open Sales orders and tap New order.", `Pick the party, brand, size, ${T.capType.toLowerCase()} and ${Box.toLowerCase()}.`, `Type quantity in ${T.units}, MRP, material-by date and dispatch date.`, "Save and confirm. A material shortfall shows straight away."],
        excel: "Production demand sheet", href: `${P}/orders`, go: "Open Sales orders", check: "myOrder" },
      { id: "track", title: "Follow the order", why: "The status moves by itself: confirmed → in production → packed → dispatched.",
        how: ["Open Sales orders and tap an order to see what's made and sent."], href: `${P}/orders`, go: "Open Sales orders" },
      stock,
    ] },
    { role: "procurement", title: "Procurement: keep material in stock", sub: "Buy before the line runs out.", steps: [
      { id: "low", title: "Watch low stock", why: "Items below their reorder level turn amber.",
        how: ["Open Plant dashboard or Plant stock → Raw material.", "Low and Out of stock items need buying."], excel: "Live Material sheet", href: `${P}/stock`, go: "Open Plant stock" },
      { id: "orders", title: "Check what orders need", why: "Confirmed orders reserve material. A shortfall shows on the order.",
        how: ["Open Sales orders and look for shortfalls."], excel: "Production demand sheet", href: `${P}/orders`, go: "Open Sales orders" },
      { id: "grn", title: "Check what arrived", why: "Goods inward lists every receipt against your suppliers.",
        how: ["Open Goods inward."], excel: "Stock Inward sheet", href: `${P}/inward`, go: "Open Goods inward", check: "grn" },
    ] },
    { role: "accounts", title: "Accounts: bill what went out", sub: "Dispatches are what you bill.", steps: [
      { id: "dispatch", title: "See what was dispatched", why: "Each dispatch has its challan, party and quantity.",
        how: ["Open Dispatch.", "Make invoice from a dispatch if invoicing is switched on."], excel: "Stock Outward sheet", href: `${P}/dispatch`, go: "Open Dispatch", check: "dispatch" },
      { id: "reports", title: "Reports", why: "Production, consumption and dispatch for any dates, with CSV download.",
        how: ["Open Plant reports, pick dates, tap CSV."], href: `${P}/reports`, go: "Open Plant reports" },
    ] },
    { role: "auditor", title: "Auditor: check the numbers", sub: "Everything is read-only for you.", steps: [
      { id: "moves", title: "Stock movements", why: "Every entry that moved stock, with who made it and when.",
        how: ["Open Plant stock → Stock movements.", "Filter by item and dates."], excel: "Stock Inward and Stock Outward sheets", href: `${P}/stock`, go: "Open Plant stock" },
      { id: "reports", title: "Reports", why: "Reconciliation shows opening, received, used, wasted and closing for each material.",
        how: ["Open Plant reports → Reconciliation."], excel: "Live Material sheet", href: `${P}/reports`, go: "Open Plant reports" },
    ] },
  ];
}
