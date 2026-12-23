import type { Category, ChoiceGroup, Currency, Deliverable, Discount, Impact, Milestone, ProposalContent, Settings } from "@/domain/schema";

/** A fictional studio with fictional clients. Dates are supplied by the seed, relative to today. */

export const DEMO_SETTINGS: Settings = {
  ownerName: "Mara Villareal",
  ownerRole: "Founder and design lead",
  email: "mara@habagat.example",
  businessName: "Habagat Studio",
  location: "Makati, Metro Manila",
  timezone: "Asia/Manila",
  defaultCurrency: "PHP",
  capacityHoursPerWeek: 60,
  accentColor: "#3F3DD9",
  defaultTerms:
    "Invoices are payable within 15 days by bank transfer. Prices exclude VAT. Two rounds of revisions are included for each design deliverable. Work outside the accepted scope is quoted separately before it starts.",
  logoDataUrl: null,
};

type Options = Partial<Pick<Deliverable, "required" | "suggested" | "dependsOn">> & { impact?: Impact; group?: string };

const deliverable =
  (categoryId: string) =>
  (id: string, title: string, price: number, effortHours: number, o: Options, summary: string, details: string): Deliverable => ({
    id,
    categoryId,
    title,
    summary,
    details,
    priceMinor: price * 100,
    effortHours,
    required: o.required ?? false,
    suggested: o.suggested ?? false,
    impact: o.impact ?? (o.required ? "high" : "medium"),
    dependsOn: o.dependsOn ?? [],
    choiceGroupId: o.group ?? null,
  });

const milestone = (id: string, title: string, share: number, progress: number, description: string): Milestone => ({
  id, title, description, shareBp: share * 100, progressBp: progress * 100,
});

type Dates = { expiresOn: string | null; startOn: string | null };
type Draft = Omit<ProposalContent, "capacityHoursPerWeek" | "bufferPercent" | "paymentTerms" | "currency" | "choiceGroups" | "discounts" | "notes" | "internalNotes" | keyof Dates> & {
  currency?: Currency;
  choiceGroups?: ChoiceGroup[];
  discounts?: Discount[];
  notes?: string;
  internalNotes?: string;
};
const build = (draft: Draft) => (dates: Dates): ProposalContent => ({
  title: draft.title,
  client: draft.client,
  intro: draft.intro,
  description: draft.description,
  currency: draft.currency ?? "PHP",
  expiresOn: dates.expiresOn,
  startOn: dates.startOn,
  capacityHoursPerWeek: DEMO_SETTINGS.capacityHoursPerWeek,
  bufferPercent: 15,
  categories: draft.categories,
  choiceGroups: draft.choiceGroups ?? [],
  deliverables: draft.deliverables,
  milestones: draft.milestones,
  discounts: draft.discounts ?? [],
  paymentTerms: DEMO_SETTINGS.defaultTerms,
  notes: draft.notes ?? "",
  internalNotes: draft.internalNotes ?? "",
});
const cat = (id: string, name: string, description: string): Category => ({ id, name, description });

const design = deliverable("design");
const catalog = deliverable("catalog");
const service = deliverable("service");
const publishing = deliverable("publishing");
const launch = deliverable("launch");

export const FLAGSHIP_ITEM = "isla-discovery";

export const applianceRedesign = build({
  title: "Isla Appliances website redesign",
  client: { name: "Paolo Santillan", company: "Isla Home Appliances", email: "paolo@isla.example" },
  intro:
    "Your customers compare appliances on three tabs and a chat thread. This proposal brings that decision onto one site: clear specifications, honest comparisons, and a direct path to a store near them.",
  description:
    "Isla sells 240 models through 38 partner stores, and most buyers research online before visiting one. The current site hides specifications in PDF brochures and has no way to compare models. We will rebuild it around the buying decision, then connect it to warranty and service so the relationship continues after the sale.",
  categories: [
    cat("design", "Strategy and design", "Understanding how people choose an appliance, then designing for it."),
    cat("catalog", "Product catalog", "Where most visitors will spend their time."),
    cat("service", "Stores and service", "Everything between choosing a model and owning it for ten years."),
    cat("publishing", "Publishing", "How your team keeps the site current."),
    cat("launch", "Launch and care", "Moving over safely and staying healthy afterwards."),
  ],
  choiceGroups: [
    { id: "cms", name: "Publishing tools", description: "Every site needs one. Choose by how many people will be editing.", mode: "exactly_one" },
    { id: "care", name: "Care plan", description: "Optional support after launch. Choose one, or skip it.", mode: "at_most_one" },
  ],
  deliverables: [
    design(FLAGSHIP_ITEM, "Discovery and content audit", 45_000, 24, { required: true }, "Interviews with buyers and store staff, plus a full inventory of today's content.", "Six buyer interviews, two store visits, a review of search and support logs, and an audit of all 240 product pages. You receive a findings report and a prioritized list of what to keep, rewrite and retire."),
    design("isla-ux", "Site structure and wireframes", 60_000, 32, { required: true, dependsOn: [FLAGSHIP_ITEM] }, "A clear map of the site and working wireframes for every key page.", "Navigation, page templates and key journeys as clickable wireframes, tested with five buyers before visual design begins."),
    design("isla-visual", "Visual design system", 95_000, 48, { required: true, dependsOn: ["isla-ux"] }, "The new look, documented as reusable components for phone and desktop.", "Typography, color, photography rules and around 30 components, designed for phones first because that is where 78% of your visitors are. Delivered in Figma with usage notes."),
    design("isla-photo", "Photography direction", 38_000, 16, { impact: "low", dependsOn: ["isla-visual"] }, "A shot list, styling guide and one supervised studio day.", "We plan the shoot, attend for a day and edit 40 hero images. Studio and photographer fees are billed at cost."),

    catalog("isla-catalog", "Product catalog", 120_000, 60, { required: true, dependsOn: ["isla-visual"] }, "Category and product pages for all 240 models.", "Category pages with filters, product pages with galleries, energy ratings and downloadable manuals, and a spreadsheet import so your team can update models in bulk."),
    catalog("isla-specs", "Structured specifications", 48_000, 26, { impact: "medium", dependsOn: ["isla-catalog"] }, "Turns brochure PDFs into data that can be searched and compared.", "A consistent set of attributes for each product type, such as capacity, wattage and dimensions, with the first import done for you. Comparison, the product finder and spare parts all rely on this."),
    catalog("isla-compare", "Side-by-side comparison", 55_000, 28, { impact: "high", suggested: true, dependsOn: ["isla-specs"] }, "Compare up to four models, with the differences highlighted.", "Buyers told us this is the tool they miss most. Includes a shareable link so a household can decide together."),
    catalog("isla-finder", "Guided product finder", 68_000, 34, { impact: "high", dependsOn: ["isla-specs"] }, "Five plain questions that lead to three suitable models.", "Asks about household size, space and electricity budget, then explains each recommendation. Your team can edit the questions and rules."),
    catalog("isla-search", "Instant search and filters", 42_000, 20, { impact: "high", suggested: true, dependsOn: ["isla-catalog"] }, "Results as people type, forgiving of typos and model numbers.", "Searches products, manuals and help articles together. Understands partial model numbers from old receipts."),
    catalog("isla-reviews", "Ratings and reviews", 36_000, 18, { impact: "low", dependsOn: ["isla-catalog"] }, "Verified reviews with moderation tools.", "Customers are invited to review 30 days after purchase. Staff approve or reply before anything goes live."),

    service("isla-stores", "Store locator", 44_000, 22, { impact: "high", suggested: true }, "The nearest partner store, with hours, directions and stock notes.", "Covers all 38 stores. Uses the visitor's location if they allow it, or a city search if they do not."),
    service("isla-accounts", "Customer accounts", 62_000, 32, { impact: "medium" }, "One place for a customer's appliances, warranties and visits.", "Sign-in with a mobile number and one-time code. Service booking and warranty registration both build on this."),
    service("isla-warranty", "Online warranty registration", 58_000, 30, { impact: "medium", dependsOn: ["isla-accounts"] }, "Replaces the paper card with a two-minute form.", "Customers photograph their receipt and serial number. Your service team gets a searchable record and a monthly export."),
    service("isla-booking", "Service booking", 72_000, 38, { impact: "high", dependsOn: ["isla-accounts"] }, "Customers choose a repair slot, and technicians see it instantly.", "Handles coverage areas, technician calendars, SMS reminders and rescheduling."),
    service("isla-bulk", "Bulk order requests", 28_000, 14, { impact: "medium", suggested: true, dependsOn: ["isla-catalog"] }, "A short request form for developers, hotels and offices.", "Buyers add models and quantities to a list and send it to your commercial team, who reply with a quote."),
    service("isla-parts", "Spare parts lookup", 64_000, 34, { impact: "low", dependsOn: ["isla-specs"] }, "Find the right part by model number, with a diagram.", "Covers the 60 best-selling models at launch. More can be added through the same import."),

    publishing("isla-cms-core", "Essential editor", 35_000, 18, { group: "cms", impact: "medium" }, "Simple editing for one or two people.", "Edit products, pages and promotions with live preview. Changes publish immediately."),
    publishing("isla-cms-team", "Editorial workspace", 85_000, 42, { group: "cms", impact: "high" }, "Drafts, approvals and scheduling for a marketing team.", "Adds roles, review steps, scheduled campaigns and version history, plus support for more than one language."),
    publishing("isla-filipino", "Filipino language edition", 52_000, 26, { impact: "medium", dependsOn: ["isla-cms-team"] }, "The full site in Filipino, with a language switch.", "Includes translation of navigation, help content and the 60 best-selling products. Needs the editorial workspace, which manages both languages."),

    launch("isla-migration", "Content migration and redirects", 40_000, 22, { required: true, dependsOn: ["isla-catalog"] }, "Every existing page moved or redirected, so search rankings carry over.", "We map 610 existing addresses, migrate content, and monitor search results for four weeks after launch."),
    launch("isla-analytics", "Measurement dashboard", 30_000, 12, { impact: "high", suggested: true }, "What people search for, compare and leave without finding.", "A one-page monthly view your team can read without training, with consent handled properly."),
    launch("isla-access", "Accessibility review", 32_000, 16, { impact: "medium" }, "An independent check against WCAG 2.2 AA, with fixes included.", "Testing with screen readers, keyboard only and low vision settings. You receive the report and we fix what it finds."),
    launch("isla-care", "Care, 3 months", 24_000, 12, { group: "care", impact: "medium", suggested: true }, "Updates, monitoring and four hours of changes each month.", "Security updates, uptime monitoring and a reply within one working day."),
    launch("isla-care-plus", "Growth, 6 months", 90_000, 48, { group: "care", impact: "medium" }, "Everything in Care, plus a planned improvement every month.", "Eight hours each month, a monthly review of the numbers, and one tested improvement to the catalog or store journeys."),
  ],
  milestones: [
    milestone("isla-m1", "Kickoff", 30, 0, "Reserves the team and starts discovery."),
    milestone("isla-m2", "Design approved", 30, 40, "Wireframes and visual design signed off."),
    milestone("isla-m3", "Catalog in review", 25, 75, "Working site with real products on a private link."),
    milestone("isla-m4", "Launch", 15, 100, "Site live and redirects confirmed."),
  ],
  discounts: [{ id: "isla-d1", label: "Returning client, 5%", type: "percent", percentBp: 500 }],
  notes: "We will need product photos, current brochures and access to the existing site in the first week. One decision maker on your side keeps reviews to three working days.",
  internalNotes: "Paolo mentioned a ceiling near ₱700,000. Service booking is the item their operations team cares about most, so protect it if they cut scope.",
});

const shop = deliverable("shop");
const ops = deliverable("ops");
export const textileStore = build({
  title: "Habi Republic online store",
  client: { name: "Tala Magsino", company: "Habi Republic", email: "tala@habirepublic.example" },
  intro: "A store that sells handwoven textiles the way you do at the weekend market: with the weaver's name, the pattern's story, and an honest count of how many are left.",
  description: "Habi Republic works with 14 weaving communities and sells through markets and Instagram. This project gives you a storefront for one-of-a-kind pieces and small runs, with fulfilment that two people can manage.",
  categories: [cat("shop", "Storefront", "What customers see and buy."), cat("ops", "Running the shop", "Orders, stock and delivery.")],
  choiceGroups: [{ id: "pay", name: "Payments", description: "Choose how customers pay.", mode: "exactly_one" }],
  deliverables: [
    shop("habi-brand", "Store design", 78_000, 38, { required: true }, "Home, collection, product and story pages.", "Designed around large textile photography that still loads quickly on mobile data."),
    shop("habi-products", "Product and stock setup", 54_000, 28, { required: true, dependsOn: ["habi-brand"] }, "One-of-a-kind pieces and small runs, with accurate stock.", "Handles single pieces, size variants and pre-orders. We load your first 80 products."),
    shop("habi-weavers", "Weaver profiles", 32_000, 16, { impact: "high", suggested: true, dependsOn: ["habi-products"] }, "Each piece links to the person who made it.", "Profiles for 14 communities with photos, location and the patterns they are known for."),
    shop("habi-journal", "Journal", 22_000, 10, { impact: "low" }, "Longer stories about patterns and places.", "A simple article format with related products."),
    ops("habi-pay-local", "Local payments", 26_000, 12, { group: "pay", impact: "medium" }, "Cards, e-wallets and bank transfer.", "Covers customers paying in pesos, with automatic receipts."),
    ops("habi-pay-global", "Local and international payments", 48_000, 24, { group: "pay", impact: "high", suggested: true }, "Adds overseas cards and prices in US dollars.", "Shows dollar prices to overseas visitors and settles in pesos."),
    ops("habi-ship", "Delivery rates and tracking", 38_000, 20, { impact: "high", suggested: true }, "Live courier rates and tracking messages.", "Metro Manila, provincial and overseas rates at checkout, with tracking sent by email and SMS."),
    ops("habi-wholesale", "Wholesale accounts", 46_000, 24, { impact: "medium", dependsOn: ["habi-products"] }, "Separate prices and minimums for stockists.", "Stockists apply, get approved, and order at wholesale prices."),
  ],
  milestones: [
    milestone("habi-m1", "Kickoff", 40, 0, "Starts store design."),
    milestone("habi-m2", "Store in review", 40, 60, "Working store with your first products."),
    milestone("habi-m3", "Opening day", 20, 100, "Store open to customers."),
  ],
  discounts: [{ id: "habi-d1", label: "Social enterprise rate", type: "fixed", amountMinor: 15_000_00 }],
  internalNotes: "Great portfolio piece. Tala wants to open before the next trade fair.",
});

const guest = deliverable("guest");
const floor = deliverable("floor");
export const reservations = build({
  title: "Mesa Norte reservation platform",
  client: { name: "Inigo Barretto", company: "Mesa Norte Group", email: "inigo@mesanorte.example" },
  intro: "Three restaurants, one reservation book. Guests get a confirmed table in under a minute, and your managers stop reconciling calls, messages and a paper ledger.",
  description: "Mesa Norte takes about 900 bookings a week by phone and direct message, and one in six guests does not arrive. This platform puts every channel in one book and reduces no-shows with reminders and deposits.",
  categories: [cat("guest", "For guests", "Booking, reminders and changes."), cat("floor", "For the floor team", "Tables, timing and service notes.")],
  choiceGroups: [{ id: "noshow", name: "No-show protection", description: "Choose the approach that suits your guests.", mode: "at_most_one" }],
  deliverables: [
    guest("mesa-book", "Online booking", 88_000, 44, { required: true }, "Live availability for all three restaurants.", "Party size, seating area and special requests, in English and Filipino. Works from your site, search results and Instagram."),
    guest("mesa-remind", "Reminders and changes", 34_000, 18, { impact: "high", suggested: true, dependsOn: ["mesa-book"] }, "SMS reminders with one tap to confirm, move or cancel.", "Released tables return to availability at once."),
    guest("mesa-hold", "Card hold", 42_000, 22, { group: "noshow", impact: "medium", suggested: true, dependsOn: ["mesa-book"] }, "A card on file, charged only for a no-show.", "Set by day, party size or restaurant. Staff can waive it for regulars."),
    guest("mesa-prepay", "Prepaid menus", 56_000, 28, { group: "noshow", impact: "medium", dependsOn: ["mesa-book"] }, "Guests pay for set menus when they book.", "Best for tasting menus and holidays. Includes refunds and transfers."),
    guest("mesa-wait", "Walk-in waitlist", 36_000, 18, { impact: "medium", dependsOn: ["mesa-floor"] }, "Guests join from a QR code and get a text when a table is ready.", "Shows an estimated wait based on tonight's pace."),
    floor("mesa-floor", "Floor plan and table view", 96_000, 48, { required: true, dependsOn: ["mesa-book"] }, "Tonight's service on one tablet screen.", "Drag bookings between tables, see late arrivals, and split or join tables."),
    floor("mesa-notes", "Guest notes and history", 40_000, 20, { impact: "high", suggested: true, dependsOn: ["mesa-floor"] }, "Allergies, favorites and past visits at the host stand.", "Shared across the three restaurants, with access limited by role."),
    floor("mesa-report", "Weekly performance report", 28_000, 12, { impact: "low", dependsOn: ["mesa-floor"] }, "Covers, no-shows and table turns, sent every Monday.", "Compares restaurants and flags unusual weeks."),
    floor("mesa-train", "On-site training", 24_000, 12, { impact: "medium", suggested: true }, "A half day at each restaurant, before opening.", "Includes a printed quick guide for new hosts."),
  ],
  milestones: [
    milestone("mesa-m1", "Kickoff", 40, 0, "Starts design and setup."),
    milestone("mesa-m2", "Pilot at one restaurant", 30, 60, "Two weeks of live service."),
    milestone("mesa-m3", "All restaurants live", 30, 100, "Every location switched over."),
  ],
  internalNotes: "Comparing us with an off-the-shelf tool. Our edge is the shared guest history.",
});

const site = deliverable("site");
const motion = deliverable("motion");
export const creativePortfolio = build({
  title: "Studio Alon portfolio",
  client: { name: "Bea Lontoc", company: "Studio Alon", email: "bea@studioalon.example" },
  intro: "A portfolio that gets out of the way. Large images, few words, and case studies that show how the work was made.",
  description: "Studio Alon has a decade of set and exhibition design scattered across social posts. We will edit it to 20 projects and present them with the care you give a physical space.",
  categories: [cat("site", "The site", "Structure, design and build."), cat("motion", "Presentation", "How the work moves and feels.")],
  deliverables: [
    site("alon-edit", "Portfolio edit", 28_000, 14, { required: true }, "We choose 20 projects with you and shape the story of each.", "Two working sessions, then a written outline for each case study."),
    site("alon-build", "Design and build", 86_000, 44, { required: true, dependsOn: ["alon-edit"] }, "Home, projects, about and contact.", "Custom layouts for exhibitions, sets and installations. You can edit everything."),
    site("alon-press", "Press and awards page", 14_000, 6, { impact: "low", dependsOn: ["alon-build"] }, "An archive that is easy to keep current.", "Links, scans and dates, sorted by year."),
    motion("alon-motion", "Project transitions", 34_000, 18, { impact: "medium", suggested: true, dependsOn: ["alon-build"] }, "Images carry from one page to the next.", "Tuned for phones, and turned off for visitors who prefer less movement."),
    motion("alon-film", "Process films", 48_000, 22, { impact: "medium" }, "Three 40-second films from your build footage.", "Editing, color and captions. You supply the footage."),
  ],
  milestones: [milestone("alon-m1", "Kickoff", 50, 0, "Starts the edit."), milestone("alon-m2", "Launch", 50, 100, "Site live.")],
  internalNotes: "Lost on timing, not price. Worth another conversation in the new year.",
});

const core = deliverable("core");
const social = deliverable("social");
export const mobileApp = build({
  title: "Lakad walking app, first release",
  client: { name: "Jun Aquino", company: "Lakad Labs", email: "jun@lakad.example" },
  currency: "USD",
  intro: "An app for people who would rather walk. This first release helps them find a shaded route, finish it, and come back tomorrow.",
  description: "Lakad has route data for 11 cities and a waiting list of 6,000 people. We will design and build the first public release for iPhone and Android from one codebase.",
  categories: [cat("core", "Core experience", "What the first release cannot ship without."), cat("social", "Coming back", "Reasons to open the app again.")],
  choiceGroups: [{ id: "platform", name: "Platforms", description: "Where the first release will be available.", mode: "exactly_one" }],
  deliverables: [
    core("lakad-design", "Product design", 5_200, 60, { required: true }, "Flows, interface and a tested prototype.", "Two rounds of testing with people from your waiting list."),
    core("lakad-routes", "Routes and live map", 7_800, 90, { required: true, dependsOn: ["lakad-design"] }, "Find, follow and finish a route, even with a weak signal.", "Offline maps, shade and elevation overlays, and voice cues."),
    core("lakad-ios", "iPhone only", 2_400, 28, { group: "platform", impact: "medium" }, "Launch on one platform and learn quickly.", "Includes store listing and review support."),
    core("lakad-both", "iPhone and Android", 5_600, 64, { group: "platform", impact: "high", suggested: true }, "Reach your whole waiting list on day one.", "Testing on 12 devices, with both store listings."),
    social("lakad-streaks", "Weekly goals", 1_900, 22, { impact: "high", suggested: true, dependsOn: ["lakad-routes"] }, "Gentle goals that adapt to the week.", "No guilt and no lost streaks. Goals adjust after rest days."),
    social("lakad-friends", "Walk with friends", 3_400, 40, { impact: "medium", dependsOn: ["lakad-routes"] }, "Share a live route with people you choose.", "Location sharing ends when the walk ends."),
    social("lakad-health", "Health app sync", 1_600, 18, { impact: "medium", suggested: true, dependsOn: ["lakad-routes"] }, "Steps and walks shared with the phone's health app.", "People choose exactly what is shared."),
  ],
  milestones: [
    milestone("lakad-m1", "Kickoff", 30, 0, "Starts product design."),
    milestone("lakad-m2", "Beta release", 40, 65, "Private beta with 100 people."),
    milestone("lakad-m3", "Public release", 30, 100, "Live in the stores."),
  ],
});

const clinic = deliverable("clinic");
export const dentalBooking = build({
  title: "Appointment booking for Ngiti Dental",
  client: { name: "Dr. Carmela Uy", company: "Ngiti Dental Clinics", email: "carmela@ngiti.example" },
  intro: "Let patients book, move and confirm visits themselves, so your front desk can look after the people in the room.",
  description: "Two clinics share one receptionist and miss about 30 calls a day. Online booking answers them at any hour.",
  categories: [cat("clinic", "Booking", "From first visit to follow-up.")],
  deliverables: [
    clinic("ngiti-book", "Online appointments", 74_000, 38, { required: true }, "Patients choose a dentist, treatment and time.", "Respects chair availability and treatment length in both clinics."),
    clinic("ngiti-remind", "Visit reminders", 26_000, 12, { impact: "high", suggested: true, dependsOn: ["ngiti-book"] }, "SMS two days and two hours before.", "Patients reply to confirm or ask for a new time."),
    clinic("ngiti-forms", "Digital intake forms", 34_000, 18, { impact: "medium", dependsOn: ["ngiti-book"] }, "Medical history completed before arrival.", "Encrypted, and visible only to clinical staff."),
  ],
  milestones: [milestone("ngiti-m1", "Kickoff", 50, 0, "Starts setup."), milestone("ngiti-m2", "Go live", 50, 100, "Both clinics booking online.")],
});

const page = deliverable("page");
export const coffeeLaunch = build({
  title: "Kape Diwata subscription launch",
  client: { name: "Rafael Ocampo", company: "Kape Diwata", email: "rafael@kapediwata.example" },
  intro: "One page, one offer: fresh Benguet and Sagada coffee at the door every two weeks.",
  description: "A focused launch page and subscription checkout, ready before the harvest arrives.",
  categories: [cat("page", "Launch", "Everything needed to take the first order.")],
  deliverables: [
    page("kape-page", "Launch page", 48_000, 24, { required: true }, "The offer, the farms and the first order.", "Copywriting, design and build."),
    page("kape-sub", "Subscription checkout", 52_000, 26, { required: true, dependsOn: ["kape-page"] }, "Choose a roast, a grind and a schedule.", "Customers can pause, skip or change their address."),
    page("kape-quiz", "Taste quiz", 22_000, 10, { impact: "medium", suggested: true, dependsOn: ["kape-page"] }, "Four questions that suggest a roast.", "Results feed straight into checkout."),
    page("kape-gift", "Gift subscriptions", 18_000, 9, { impact: "high", suggested: true, dependsOn: ["kape-sub"] }, "Three or six deliveries, with a printed card.", "The recipient chooses their own start date."),
  ],
  milestones: [milestone("kape-m1", "Kickoff", 50, 0, "Starts the page."), milestone("kape-m2", "First order", 50, 100, "Checkout live.")],
});
