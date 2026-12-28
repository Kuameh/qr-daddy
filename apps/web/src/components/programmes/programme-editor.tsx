"use client";

import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash, WarningCircle } from "@phosphor-icons/react";
import { MAX_PROGRAMME_ITEMS, type Code, type Programme, type ProgrammeItem } from "@qr-daddy/core";
import { encode, toSvg } from "@qr-daddy/qr";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { Field, inputClass } from "@/components/generator/fields";
import { StepHeading } from "@/components/generator/step-heading";
import { StyleControls, type Look } from "@/components/generator/style-controls";
import { ProgrammePage } from "@/components/programmes/programme-page";
import { QrArt } from "@/components/qr-art";
import { primaryButton, secondaryButton } from "@/components/ui/buttons";
import { apiRequest, getApiErrorText } from "@/lib/api-client";
import { logoToSave } from "@/lib/logo";
import { QR_COLOURS } from "@/lib/qr-palette";
import { readStyle, styleFor, svgOptions } from "@/lib/qr-style";
import { clockTime, EMPTY_PROGRAMME, programmeTimes } from "@/lib/programme";

/** An item being edited: `id` keeps its inputs in place when it moves, `minutes` is as typed. */
type Row = Omit<ProgrammeItem, "minutes"> & { id: number; minutes: string };

const iconButton = "flex size-11 items-center justify-center rounded-xl text-ink-soft transition-colors duration-fast ease-out-quart enabled:active:bg-chip disabled:opacity-40 md:size-9";

function lookOf(code: Pick<Code, "style" | "logo"> | null): Look {
	if (!code) return { pattern: "rounded", colour: QR_COLOURS[0].value, logo: null };
	const style = readStyle(code.style);
	return { pattern: style.pattern, colour: style.foreground, logo: code.logo ? { href: code.logo, size: style.logoSize ?? "medium" } : null };
}

/**
 * Makes or changes an event programme. Saving a new one makes its dynamic code and opens it, ready
 * to download; `code` is the one being changed. The page preview is the page itself.
 */
export function ProgrammeEditor({ code, programme: saved = EMPTY_PROGRAMME }: {
	code: Pick<Code, "id" | "style" | "logo" | "shortUrl"> | null;
	programme?: Programme;
}) {
	const router = useRouter();
	const nextId = useRef(saved.items.length || 1);
	const [details, setDetails] = useState({ title: saved.title, organiser: saved.organiser ?? "", date: saved.date ?? "", venue: saved.venue ?? "", startsAt: saved.startsAt });
	const [rows, setRows] = useState<Row[]>(() =>
		saved.items.length > 0
			? saved.items.map((item, id) => ({ ...item, id, minutes: String(item.minutes) }))
			: [{ id: 0, minutes: "10", title: "", lead: "", highlight: false }],
	);
	const [look, setLook] = useState<Look>(() => lookOf(code));
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const programme = useMemo<Programme>(
		() => ({
			...details,
			organiser: details.organiser || null,
			date: details.date || null,
			venue: details.venue || null,
			startsAt: details.startsAt || EMPTY_PROGRAMME.startsAt,
			items: rows.map(({ minutes, title, lead, highlight }) => ({ minutes: Math.max(0, Math.trunc(Number(minutes)) || 0), title, lead, highlight })),
		}),
		[details, rows],
	);
	const { starts } = programmeTimes(programme);
	const style = useMemo(() => styleFor(look.pattern, look.colour, look.logo?.size), [look]);
	const qrSvg = useMemo(
		() => toSvg(encode(code?.shortUrl ?? "https://q.ashiangmor.com/000000", { withLogo: look.logo !== null }), svgOptions(style, look.logo?.href)),
		[code, look.logo, style],
	);

	const set = (patch: Partial<typeof details>) => setDetails((current) => ({ ...current, ...patch }));
	const setRow = (id: number, patch: Partial<Row>) => setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
	const addRow = () => setRows((current) => [...current, { id: nextId.current++, minutes: "10", title: "", lead: "", highlight: false }]);
	const move = (from: number, to: number) =>
		setRows((current) => {
			const next = [...current];
			next.splice(to, 0, ...next.splice(from, 1));
			return next;
		});

	async function save(e: FormEvent) {
		e.preventDefault();
		setSaving(true);
		setError(null);
		const fail = (message: string) => {
			setSaving(false);
			setError(message);
		};
		const logo = look.logo ? await logoToSave(look.logo.href) : null;
		if (look.logo && !logo) return fail("That logo has too much detail to keep. Use a simpler one, or remove it.");
		// The start time is sent as typed, so clearing it is caught rather than guessed.
		const body = { programme: { ...programme, startsAt: details.startsAt }, style, logo };
		const result = code
			? await apiRequest<Code>(`/api/codes/${code.id}`, "PATCH", body)
			: await apiRequest<Code>("/api/codes", "POST", body);
		if (!result.ok) return fail(getApiErrorText(result));
		router.push(`/app/codes/${result.data.id}`);
		router.refresh();
	}

	return (
		<form onSubmit={save} onChange={() => setError(null)} noValidate className="flex flex-col gap-6">
			<div className="flex flex-col gap-3">
				<a href={code ? `/app/codes/${code.id}` : "/app"} className="flex h-11 items-center gap-2 self-start text-sm text-ink-soft"><ArrowLeft size={18} /> {code ? "Back to your code" : "Your codes"}</a>
				<h1 className="font-display text-display-lg">{code ? "Edit programme" : "New programme"}</h1>
				<p className="max-w-150 text-base text-ink-soft">People scan the code and see your order of events. You can change it any time, even after printing.</p>
			</div>

			{/* clip, not hidden: hidden would stop the preview from following the scroll. */}
			<div className="flex flex-col overflow-clip rounded-2xl border border-line bg-surface md:flex-row">
				<div className="flex w-full shrink-0 flex-col gap-5 p-4 md:w-110 md:p-6">
					<StepHeading n={1}>What's on?</StepHeading>
					<Field label="Title">
						<textarea className={`${inputClass} h-24 py-3 md:h-24`} placeholder="Launch of our new campus" value={details.title} onChange={(e) => set({ title: e.target.value })} />
					</Field>
					<Field label="Organiser (optional)">
						<input className={inputClass} autoComplete="organization" value={details.organiser} onChange={(e) => set({ organiser: e.target.value })} />
					</Field>
					<div className="grid grid-cols-2 gap-3">
						<Field label="Date (optional)">
							<input type="date" className={inputClass} value={details.date} onChange={(e) => set({ date: e.target.value })} />
						</Field>
						<Field label="Starts at">
							<input type="time" className={inputClass} value={details.startsAt} onChange={(e) => set({ startsAt: e.target.value })} />
						</Field>
					</div>
					<Field label="Venue (optional)">
						<input className={inputClass} value={details.venue} onChange={(e) => set({ venue: e.target.value })} />
					</Field>

					<div className="h-px bg-line" />
					<StepHeading n={2}>In what order?</StepHeading>
					<ol className="flex flex-col gap-3">
						{rows.map((row, i) => (
							<li key={row.id} className="flex flex-col gap-3 rounded-xl border border-line-strong p-3" aria-label={`Item ${i + 1}`}>
								<div className="flex items-center justify-between">
									<span className="text-sm font-medium tabular-nums">{i + 1}. {clockTime(starts[i])}</span>
									<span className="flex">
										<button type="button" className={iconButton} aria-label={`Move item ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp size={18} /></button>
										<button type="button" className={iconButton} aria-label={`Move item ${i + 1} down`} disabled={i === rows.length - 1} onClick={() => move(i, i + 1)}><ArrowDown size={18} /></button>
										<button type="button" className={iconButton} aria-label={`Remove item ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows(rows.filter((r) => r.id !== row.id))}><Trash size={18} /></button>
									</span>
								</div>
								<Field label="What happens">
									<input className={inputClass} placeholder="Welcome address" value={row.title} onChange={(e) => setRow(row.id, { title: e.target.value })} />
								</Field>
								<div className="flex gap-3">
									<div className="min-w-0 flex-1">
										<Field label="Who leads (optional)">
											<input className={inputClass} placeholder="MC" value={row.lead ?? ""} onChange={(e) => setRow(row.id, { lead: e.target.value })} />
										</Field>
									</div>
									<div className="w-24">
										<Field label="Minutes">
											<input className={inputClass} inputMode="numeric" value={row.minutes} onChange={(e) => setRow(row.id, { minutes: e.target.value.replace(/\D/g, "") })} />
										</Field>
									</div>
								</div>
								<label className="flex min-h-11 items-center gap-2.5 text-sm md:min-h-0">
									<input type="checkbox" className="size-4.5 accent-ink" checked={row.highlight} onChange={(e) => setRow(row.id, { highlight: e.target.checked })} />
									Make it stand out
								</label>
							</li>
						))}
					</ol>
					<button type="button" className={`${secondaryButton} gap-2`} disabled={rows.length >= MAX_PROGRAMME_ITEMS} onClick={addRow}><Plus size={20} /> Add item</button>

					<div className="h-px bg-line" />
					<StepHeading n={3}>Make it yours</StepHeading>
					<StyleControls look={look} onChange={setLook} />
				</div>

				<div className="flex min-w-0 flex-1 flex-col items-center gap-6 border-t border-line bg-surface-sunken p-4 md:border-t-0 md:border-l md:p-8">
					<div className="flex w-full flex-col items-center gap-6 md:sticky md:top-8">
						<div className="w-40 rounded-3xl border-3 border-sticker-edge bg-sticker p-3 shadow-hard"><QrArt svg={qrSvg} label="How your QR code will look" /></div>
						<div className="flex w-full max-w-100 flex-col gap-2">
							<h2 className="text-sm text-ink-soft">What people see when they scan</h2>
							<div className="max-h-160 overflow-y-auto rounded-2xl border border-line-strong" tabIndex={0} role="region" aria-label="Page preview">
								<ProgrammePage programme={programme} style={style} logo={look.logo?.href ?? null} />
							</div>
						</div>
					</div>
				</div>
			</div>

			<div className="sticky bottom-0 -mx-4 flex flex-col gap-3 border-t border-line bg-paper px-4 pt-3 pb-7 md:-mx-10 md:flex-row md:items-center md:justify-end md:px-10 md:py-4">
				{error && (
					<p role="alert" className="flex items-start gap-2 text-sm text-danger motion-safe:animate-callout-in">
						<WarningCircle size={18} className="mt-px shrink-0" />{error}
					</p>
				)}
				<button type="submit" className={primaryButton} disabled={saving}>{saving ? "Saving…" : code ? "Save changes" : "Save and get the code"}</button>
			</div>
		</form>
	);
}
