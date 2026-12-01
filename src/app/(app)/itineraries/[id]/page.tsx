"use client";
import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, Copy, CopyPlus, ExternalLink, MessageCircle, Plus, Printer, ReceiptText, Save, Trash2 } from "lucide-react";
import { api, useApi } from "@/lib/client";
import { cn, fmtDate, toDateInput, waLink } from "@/lib/format";
import { ITINERARY_STATUSES } from "@/lib/constants";
import { Badge, Button, Card, ErrorState, Field, PageLoader, Tabs, useUi } from "@/components/ui";
import { EntityPicker } from "@/components/forms";
import { dayDate, durationLabel, ItineraryDocument, type ItineraryCompany } from "@/components/itinerary-doc";
import { blankDay, defaultSharing, type DayDraft } from "@/lib/itinerary-template";
import { childBaseRate, childPercentFor, describeChildRules, packageValue, DEFAULT_CHILD_RULES, type ChildRule } from "@/lib/pricing";
import { money } from "@/lib/format";

type Draft = {
  title: string;
  guestName: string;
  destination: string;
  startDate: string;
  adults: string;
  children: string;
  startPoint: string;
  endPoint: string;
  days: DayDraft[];
  inclusions: string;
  exclusions: string;
  pricePerAdult: string;
  pricePerChild: string;
  priceDouble: string;
  priceTriple: string;
  adultsDouble: string;
  adultsTriple: string;
  childDetails: { age: string; percent: string }[];
  bestTime: string;
  showBestTime: boolean;
  priceNote: string;
  notes: string;
  status: string;
};
type Res = {
  itinerary: Omit<Draft, "startDate" | "adults" | "children" | "pricePerAdult" | "pricePerChild" | "priceDouble" | "priceTriple" | "adultsDouble" | "adultsTriple" | "childDetails"> & {
    _id: string;
    startDate?: string;
    adults: number;
    children: number;
    pricePerAdult: number;
    pricePerChild: number;
    priceDouble?: number;
    priceTriple?: number;
    adultsDouble?: number;
    adultsTriple?: number;
    childDetails?: { age: number; percent: number }[];
    shareToken: string;
    customer?: { _id: string; name: string; phone?: string } | null;
    lead?: { _id: string; name: string; phone?: string } | null;
    invoice?: { _id: string; number: string } | null;
  };
  company: ItineraryCompany;
};

const toDraft = (it: Res["itinerary"]): Draft => ({
  title: it.title,
  guestName: it.guestName ?? "",
  destination: it.destination ?? "",
  startDate: it.startDate ? toDateInput(it.startDate) : "",
  adults: String(it.adults ?? 0),
  children: String(it.children ?? 0),
  startPoint: it.startPoint ?? "",
  endPoint: it.endPoint ?? "",
  days: (it.days ?? []).map((d) => ({ title: d.title ?? "", description: d.description ?? "", stay: d.stay ?? "", meals: { breakfast: !!d.meals?.breakfast, lunch: !!d.meals?.lunch, dinner: !!d.meals?.dinner }, activities: d.activities ?? "", transport: d.transport ?? "" })),
  inclusions: it.inclusions ?? "",
  exclusions: it.exclusions ?? "",
  pricePerAdult: String(it.pricePerAdult ?? 0),
  pricePerChild: String(it.pricePerChild ?? 0),
  priceDouble: String(it.priceDouble ?? 0),
  priceTriple: String(it.priceTriple ?? 0),
  adultsDouble: String(it.adultsDouble ?? 0),
  adultsTriple: String(it.adultsTriple ?? 0),
  // older itineraries had one flat child price: turn it into one row per child (age to be filled in)
  childDetails: it.childDetails?.length
    ? it.childDetails.map((c) => ({ age: String(c.age), percent: String(c.percent) }))
    : Array.from({ length: it.children ?? 0 }, () => ({ age: "", percent: it.pricePerAdult && it.pricePerChild ? String(Math.round((it.pricePerChild / it.pricePerAdult) * 100)) : "" })),
  bestTime: it.bestTime ?? "",
  showBestTime: !!it.showBestTime,
  priceNote: it.priceNote ?? "",
  notes: it.notes ?? "",
  status: it.status ?? "draft",
});

export default function ItineraryEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { toast, confirm } = useUi();
  const { data, error, mutate } = useApi<Res>(`/api/itineraries/${id}`, { revalidateOnFocus: false });
  const [d, setD] = useState<Draft | null>(null);
  const [guest, setGuest] = useState<{ kind: "lead" | "customer"; id: string; name: string } | null>(null);
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [busy, setBusy] = useState(false);
  const { data: st } = useApi<{ settings: { pricing?: { childRules?: ChildRule[] } } }>("/api/settings", { revalidateOnFocus: false });
  const childRules = st?.settings.pricing?.childRules ?? DEFAULT_CHILD_RULES;
  useEffect(() => {
    if (!data) return;
    setD(toDraft(data.itinerary));
    const it = data.itinerary;
    setGuest(it.customer ? { kind: "customer", id: it.customer._id, name: it.customer.name } : it.lead ? { kind: "lead", id: it.lead._id, name: it.lead.name } : null);
  }, [data]);
  const saved = useMemo(() => (data ? JSON.stringify(toDraft(data.itinerary)) : ""), [data]);
  const savedGuest = data ? (data.itinerary.customer?._id ?? data.itinerary.lead?._id ?? "") : "";
  const dirty = !!d && (JSON.stringify(d) !== saved || (guest?.id ?? "") !== savedGuest);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data || !d) return <PageLoader />;
  const it = data.itinerary;
  const set = (patch: Partial<Draft>) => setD((p) => (p ? { ...p, ...patch } : p));
  const setDay = (i: number, patch: Partial<DayDraft>) => set({ days: d.days.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const moveDay = (i: number, to: number) => {
    const next = [...d.days];
    [next[i], next[to]] = [next[to], next[i]];
    set({ days: next });
  };
  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/it/${it.shareToken}` : "";
  const firstName = (d.guestName || guest?.name || "").split(" ")[0];

  const save = async (extra: Partial<Draft> = {}) => {
    const body = { ...d, ...extra };
    if (body.title.trim().length < 2) return toast("Give the itinerary a title", "error"), false;
    if (body.childDetails.some((c) => c.age === "" || !(Number(c.age) >= 0 && Number(c.age) <= 17))) return toast("Enter each child's age (0–17) in the price section", "error"), false;
    if ((Number(body.adultsDouble) || 0) + (Number(body.adultsTriple) || 0) > (Number(body.adults) || 0)) return toast("More adults on double / triple sharing than adults travelling", "error"), false;
    setBusy(true);
    try {
      await api(`/api/itineraries/${id}`, {
        method: "PATCH",
        body: {
          ...body,
          startDate: body.startDate || null,
          adults: Number(body.adults) || 0,
          pricePerAdult: Number(body.pricePerAdult) || 0,
          pricePerChild: body.childDetails.length ? 0 : Number(body.pricePerChild) || 0,
          priceDouble: Number(body.priceDouble) || 0,
          priceTriple: Number(body.priceTriple) || 0,
          adultsDouble: Number(body.adultsDouble) || 0,
          adultsTriple: Number(body.adultsTriple) || 0,
          childDetails: body.childDetails.map((c) => ({ age: Number(c.age), percent: Number(c.percent) || 0 })),
          children: body.childDetails.length,
          customer: guest?.kind === "customer" ? guest.id : null,
          lead: guest?.kind === "lead" ? guest.id : null,
        },
      });
      await mutate();
      toast("Itinerary saved");
      return true;
    } catch (e) {
      toast((e as Error).message, "error");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const ensureSaved = async () => (dirty ? await save() : true);
  const share = async () => {
    if (!(await ensureSaved())) return;
    window.open(waLink((guest && (it.customer?.phone || it.lead?.phone)) || "", `Hello ${firstName || ""}, here is your travel plan “${d.title}” from ${data.company.name ?? "Aalat Travels"}:\n${shareUrl}`), "_blank");
    if (d.status === "draft") await save({ status: "sent" });
  };
  const copy = async () => {
    if (!(await ensureSaved())) return;
    navigator.clipboard.writeText(shareUrl).then(() => toast("Share link copied"), () => toast(shareUrl, "info"));
  };
  const duplicate = async () => {
    const r = await api<{ itinerary: { _id: string } }>(`/api/itineraries/${id}/duplicate`, { method: "POST" });
    toast("Copy created");
    router.push(`/itineraries/${r.itinerary._id}`);
  };
  const remove = async () => {
    if (!(await confirm({ title: "Delete this itinerary?", message: d.title, danger: true, confirmText: "Delete" }))) return;
    await api(`/api/itineraries/${id}`, { method: "DELETE" });
    toast("Itinerary deleted");
    router.push("/itineraries");
  };
  const toInvoice = async () => {
    if (!(await ensureSaved())) return;
    router.push(`/invoices/new?itinerary=${id}`);
  };

  const priceNums = {
    adults: Number(d.adults) || 0,
    children: d.childDetails.length,
    pricePerAdult: Number(d.pricePerAdult) || 0,
    pricePerChild: 0,
    priceDouble: Number(d.priceDouble) || 0,
    priceTriple: Number(d.priceTriple) || 0,
    adultsDouble: Number(d.adultsDouble) || 0,
    adultsTriple: Number(d.adultsTriple) || 0,
    childDetails: d.childDetails.filter((c) => c.age !== "").map((c) => ({ age: Number(c.age), percent: Number(c.percent) || 0 })),
  };
  const setChildCount = (n: number) => {
    const k = Math.max(0, Math.min(50, n));
    set({ children: String(k), childDetails: k > d.childDetails.length ? [...d.childDetails, ...Array.from({ length: k - d.childDetails.length }, () => ({ age: "", percent: "" }))] : d.childDetails.slice(0, k) });
  };
  const setChild = (i: number, v: { age?: string; percent?: string }) =>
    set({
      childDetails: d.childDetails.map((c, j) => {
        if (j !== i) return c;
        const next = { ...c, ...v };
        if (v.age !== undefined && v.age !== "" && v.percent === undefined) next.percent = String(childPercentFor(Number(v.age), childRules));
        return next;
      }),
    });
  const restAdults = Math.max(0, (Number(d.adults) || 0) - (Number(d.adultsDouble) || 0) - (Number(d.adultsTriple) || 0));

  const preview = (
    <ItineraryDocument
      it={{ ...d, ...priceNums, guestName: d.guestName || guest?.name, startDate: d.startDate || null }}
      company={data.company}
    />
  );

  return (
    <div className="animate-fade-up pb-16">
      <Link href="/itineraries" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Itineraries
      </Link>
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h1 className="truncate font-display text-2xl font-extrabold tracking-tight">{d.title || "Untitled itinerary"}</h1>
          <p className="text-sm text-muted">
            {durationLabel(d.days.length) || "No days yet"}
            {d.startDate && ` · from ${fmtDate(d.startDate)}`}
            {it.invoice && (
              <>
                {" · "}
                <Link href={`/invoices/${it.invoice._id}`} className="font-semibold text-brand">
                  Invoice {it.invoice.number}
                </Link>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => save()} loading={busy} disabled={!dirty} icon={<Save className="h-4 w-4" />}>
            {dirty ? "Save" : "Saved"}
          </Button>
          <Button size="sm" variant="wa" onClick={share} icon={<MessageCircle className="h-4 w-4" />}>
            Share on WhatsApp
          </Button>
          <Button size="sm" variant="outline" onClick={copy} icon={<Copy className="h-4 w-4" />}>
            Copy link
          </Button>
          <Button size="sm" variant="outline" onClick={async () => (await ensureSaved()) && window.open(`/it/${it.shareToken}?print=1`, "_blank")} icon={<Printer className="h-4 w-4" />}>
            Print / PDF
          </Button>
          {!it.invoice && (
            <Button size="sm" variant="outline" onClick={toInvoice} icon={<ReceiptText className="h-4 w-4" />}>
              Create invoice
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={duplicate} icon={<CopyPlus className="h-4 w-4" />}>
            Duplicate
          </Button>
          <Button size="icon" variant="ghost" className="text-coral" onClick={remove} aria-label="Delete itinerary">
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <Tabs className="mb-4 xl:hidden" value={view} onChange={setView} items={[{ value: "edit", label: "Edit" }, { value: "preview", label: "Preview" }]} />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className={cn("space-y-4", view === "preview" && "hidden xl:block")}>
          <Card title="Trip details">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Title" required className="sm:col-span-2">
                <input className="input" value={d.title} onChange={(e) => set({ title: e.target.value })} />
              </Field>
              <Field label="Guest (customer or lead)" className="sm:col-span-2">
                <EntityPicker value={guest} onChange={(g) => (setGuest(g), set({ guestName: g?.name ?? d.guestName }))} />
              </Field>
              <Field label="Guest name on the itinerary">
                <input className="input" value={d.guestName} onChange={(e) => set({ guestName: e.target.value })} placeholder="e.g. Mr. & Mrs. Sharma" />
              </Field>
              <Field label="Destination">
                <input className="input" value={d.destination} onChange={(e) => set({ destination: e.target.value })} />
              </Field>
              <Field label="Start date" hint="Each day's date is filled in automatically">
                <input className="input" type="date" value={d.startDate} onChange={(e) => set({ startDate: e.target.value })} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Adults">
                  <input className="input" type="number" min={0} value={d.adults} onChange={(e) => set({ adults: e.target.value })} />
                </Field>
                <Field label="Children" hint="Ages in the price section">
                  <input className="input" type="number" min={0} max={50} value={d.childDetails.length} onChange={(e) => setChildCount(Number(e.target.value) || 0)} />
                </Field>
              </div>
              <Field label="Starting point">
                <input className="input" value={d.startPoint} onChange={(e) => set({ startPoint: e.target.value })} placeholder="e.g. Bagdogra Airport" />
              </Field>
              <Field label="Ending point">
                <input className="input" value={d.endPoint} onChange={(e) => set({ endPoint: e.target.value })} placeholder="e.g. NJP Station" />
              </Field>
              <Field label="Status">
                <select className="input" value={d.status} onChange={(e) => set({ status: e.target.value })}>
                  {ITINERARY_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </Card>

          <Card
            title={`Day-wise plan · ${d.days.length} day${d.days.length === 1 ? "" : "s"}`}
            action={
              <Button size="sm" variant="outline" disabled={d.days.length >= 60} icon={<Plus className="h-4 w-4" />} onClick={() => set({ days: [...d.days, blankDay(`Day ${d.days.length + 1}`)] })}>
                Add day
              </Button>
            }
          >
            {d.days.length === 0 && <p className="py-6 text-center text-sm text-muted">No days yet — add the first day.</p>}
            <ol className="space-y-3">
              {d.days.map((day, i) => {
                const date = dayDate(d.startDate, i);
                return (
                  <li key={i} className="rounded-2xl border border-line p-3">
                    <div className="mb-2 flex items-center gap-2">
                      <span className="rounded-lg bg-brand px-2 py-0.5 text-xs font-bold text-white">Day {i + 1}</span>
                      {date && <span className="text-xs font-semibold text-muted">{fmtDate(date, { weekday: "short", day: "numeric", month: "short" })}</span>}
                      <div className="ml-auto flex items-center">
                        <button type="button" disabled={i === 0} onClick={() => moveDay(i, i - 1)} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="Move day up">
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button type="button" disabled={i === d.days.length - 1} onClick={() => moveDay(i, i + 1)} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="Move day down">
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button type="button" disabled={d.days.length >= 60} onClick={() => set({ days: [...d.days.slice(0, i + 1), { ...day, meals: { ...day.meals } }, ...d.days.slice(i + 1)] })} className="rounded-lg p-1.5 text-muted hover:bg-surface-2" aria-label="Duplicate day">
                          <CopyPlus className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => set({ days: d.days.filter((_, j) => j !== i) })} className="rounded-lg p-1.5 text-muted hover:bg-coral-soft hover:text-coral" aria-label="Delete day">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <input className="input sm:col-span-2" value={day.title} onChange={(e) => setDay(i, { title: e.target.value })} placeholder="Title, e.g. Gangtok local sightseeing" aria-label="Day title" />
                      <textarea className="input sm:col-span-2" rows={2} value={day.description} onChange={(e) => setDay(i, { description: e.target.value })} placeholder="What happens this day…" aria-label="Day description" />
                      <input className="input" value={day.activities} onChange={(e) => setDay(i, { activities: e.target.value })} placeholder="Sightseeing / activities" aria-label="Activities" />
                      <input className="input" value={day.stay} onChange={(e) => setDay(i, { stay: e.target.value })} placeholder="Night stay (hotel)" aria-label="Stay" />
                      <input className="input" value={day.transport} onChange={(e) => setDay(i, { transport: e.target.value })} placeholder="Transport" aria-label="Transport" />
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(["breakfast", "lunch", "dinner"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setDay(i, { meals: { ...day.meals, [m]: !day.meals[m] } })}
                            className={cn("chip capitalize", day.meals[m] ? "bg-leaf-soft text-leaf ring-1 ring-leaf/40" : "bg-surface-2 text-muted")}
                            aria-pressed={day.meals[m]}
                          >
                            {day.meals[m] ? "✓ " : ""}
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>

          <Card title="Inclusions, exclusions & price">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Inclusions" hint="One per line">
                <textarea className="input" rows={5} value={d.inclusions} onChange={(e) => set({ inclusions: e.target.value })} />
              </Field>
              <Field label="Exclusions" hint="One per line">
                <textarea className="input" rows={5} value={d.exclusions} onChange={(e) => set({ exclusions: e.target.value })} />
              </Field>
              <div className="space-y-3 rounded-2xl border border-line p-3 sm:col-span-2">
                <p className="text-xs font-bold uppercase tracking-wider text-muted">Price per person</p>
                <div className="grid grid-cols-3 gap-2">
                  <Field label="Per person (₹)">
                    <input className="input" type="number" min={0} value={d.pricePerAdult} onChange={(e) => set({ pricePerAdult: e.target.value })} />
                  </Field>
                  <Field label="Double sharing (₹)">
                    <input className="input" type="number" min={0} value={d.priceDouble} onChange={(e) => set({ priceDouble: e.target.value })} />
                  </Field>
                  <Field label="Triple sharing (₹)">
                    <input className="input" type="number" min={0} value={d.priceTriple} onChange={(e) => set({ priceTriple: e.target.value })} />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <Field label="Adults on double sharing">
                    <input className="input" type="number" min={0} max={Number(d.adults) || 0} value={d.adultsDouble} onChange={(e) => set({ adultsDouble: e.target.value })} />
                  </Field>
                  <Field label="Adults on triple sharing">
                    <input className="input" type="number" min={0} max={Number(d.adults) || 0} value={d.adultsTriple} onChange={(e) => set({ adultsTriple: e.target.value })} />
                  </Field>
                  <div className="col-span-2 flex flex-col justify-end gap-1 pb-1 sm:col-span-1">
                    <Button size="sm" variant="ghost" onClick={() => set(Object.fromEntries(Object.entries(defaultSharing(Number(d.adults) || 0, { priceDouble: Number(d.priceDouble), priceTriple: Number(d.priceTriple) })).map(([k, v]) => [k, String(v)])) as Partial<Draft>)}>
                      Auto split
                    </Button>
                  </div>
                </div>
                <p className={cn("text-xs", restAdults < 0 ? "text-coral" : "text-muted")}>
                  {Number(d.adults) || 0} adult(s): {Number(d.adultsDouble) || 0} on double sharing, {Number(d.adultsTriple) || 0} on triple sharing, {restAdults} at the per-person price.
                </p>
              </div>
              <div className="space-y-2 rounded-2xl border border-line p-3 sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted">Children · % of per-person price by age</p>
                  <Button size="sm" variant="ghost" icon={<Plus className="h-4 w-4" />} onClick={() => setChildCount(d.childDetails.length + 1)}>
                    Add child
                  </Button>
                </div>
                {d.childDetails.length === 0 && <p className="text-sm text-muted">No children on this trip.</p>}
                {d.childDetails.map((c, i) => {
                  const amount = Math.round(childBaseRate(priceNums) * (Number(c.percent) || 0)) / 100;
                  return (
                    <div key={i} className="grid grid-cols-[auto_1fr_1fr_auto_auto] items-end gap-2">
                      <p className="pb-2.5 text-sm font-semibold">Child {i + 1}</p>
                      <Field label="Age (years)" error={c.age === "" ? "Required" : undefined}>
                        <input className="input" type="number" min={0} max={17} value={c.age} onChange={(e) => setChild(i, { age: e.target.value })} />
                      </Field>
                      <Field label="% of price">
                        <input className="input" type="number" min={0} max={100} value={c.percent} onChange={(e) => setChild(i, { percent: e.target.value })} />
                      </Field>
                      <p className="min-w-[4.5rem] pb-2.5 text-right text-sm font-semibold tabular-nums">{c.age === "" ? "—" : money(amount)}</p>
                      <button type="button" onClick={() => set({ childDetails: d.childDetails.filter((_, j) => j !== i), children: String(d.childDetails.length - 1) })} className="mb-1 grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-coral-soft hover:text-coral" aria-label={`Remove child ${i + 1}`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
                <p className="text-xs text-muted">From Settings: {describeChildRules(childRules)}. Change the % for any child if needed.</p>
              </div>
              <div className="flex items-center justify-between rounded-2xl bg-brand/10 px-4 py-3 sm:col-span-2">
                <span className="text-xs font-extrabold uppercase tracking-[0.16em] text-brand">Package value</span>
                <span className="font-display text-xl font-extrabold tabular-nums text-brand">{money(packageValue(priceNums))}</span>
              </div>
              <Field label="Best time to visit" className="sm:col-span-2">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input className="input" value={d.bestTime} onChange={(e) => set({ bestTime: e.target.value })} placeholder="e.g. October to March" />
                  <label className="flex shrink-0 items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--brand))]" checked={d.showBestTime} onChange={(e) => set({ showBestTime: e.target.checked })} />
                    Show on itinerary
                  </label>
                </div>
              </Field>
              <Field label="Price note" className="sm:col-span-2">
                <input className="input" value={d.priceNote} onChange={(e) => set({ priceNote: e.target.value })} placeholder="e.g. Per person on twin sharing" />
              </Field>
              <Field label="Internal notes (not shown to the customer)" className="sm:col-span-2">
                <textarea className="input" rows={2} value={d.notes} onChange={(e) => set({ notes: e.target.value })} />
              </Field>
            </div>
          </Card>
        </div>
        <div className={cn("min-w-0", view === "edit" && "hidden xl:block")}>
          <div className="xl:sticky xl:top-20">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-muted">Live preview</p>
              <a href={`/it/${it.shareToken}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
                Customer view <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="scrollbar-thin max-h-[calc(100dvh-9rem)] overflow-y-auto rounded-2xl">{preview}</div>
          </div>
        </div>
      </div>

      {dirty && (
        <div className="fixed inset-x-0 bottom-20 z-30 flex justify-center px-4 lg:bottom-6 lg:pl-[264px]">
          <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-2.5 shadow-pop">
            <Badge tone="sun">Unsaved changes</Badge>
            <Button size="sm" variant="ghost" onClick={() => (setD(toDraft(it)), setGuest(it.customer ? { kind: "customer", id: it.customer._id, name: it.customer.name } : it.lead ? { kind: "lead", id: it.lead._id, name: it.lead.name } : null))}>
              Discard
            </Button>
            <Button size="sm" onClick={() => save()} loading={busy}>
              Save
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
