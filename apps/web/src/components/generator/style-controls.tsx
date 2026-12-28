"use client";

import { UploadSimple, WarningCircle, X } from "@phosphor-icons/react";
import { LOGO_SIZES, type LogoSize, type Pattern } from "@qr-daddy/qr";
import { useEffect, useRef, useState } from "react";
import { canReadImage } from "@/lib/logo";
import { MIN_SCAN_CONTRAST, QR_BACKGROUND, QR_COLOURS, contrastRatio } from "@/lib/qr-palette";

const PATTERNS: Array<{ value: Pattern; label: string; glyph: string }> = [
	{ value: "square", label: "Square", glyph: "rounded-none" },
	{ value: "rounded", label: "Rounded", glyph: "rounded-md" },
	{ value: "dots", label: "Dots", glyph: "rounded-full" },
];

const LOGO_LABELS: Record<LogoSize, string> = { small: "Small", medium: "Medium", large: "Large" };
const LOGO_MAX_BYTES = 2 * 1024 * 1024;

export const LIGHT_COLOUR_WARNING = "This colour is too light for some phones to read. Pick a darker one.";

export const chip = (active: boolean) =>
	`min-h-11 rounded-full px-3.5 text-sm transition-colors duration-fast ease-out-quart md:min-h-9 md:px-3 ${active ? "bg-ink text-surface" : "bg-chip text-ink"}`;

/** How a code looks while it is being made. `logo.href` is the logo as picked. */
export interface Look {
	pattern: Pattern;
	colour: string;
	logo: { href: string; size: LogoSize } | null;
}

/** "Make it yours": pattern, colour and logo. Shared by the generator and the programme editor. */
export function StyleControls({ look, onChange }: { look: Look; onChange: (look: Look) => void }) {
	const { pattern, colour, logo } = look;
	const [logoError, setLogoError] = useState<string | null>(null);
	// Counts logo picks and removals: only the latest pick may set the logo once its file is read.
	const logoPick = useRef(0);
	// Reading a file takes a moment; the pattern or colour may change meanwhile.
	const latest = useRef(look);
	useEffect(() => {
		latest.current = look;
	});
	const tooLight = contrastRatio(colour, QR_BACKGROUND) < MIN_SCAN_CONTRAST;

	/** The preview and every download use the logo as picked; only saving makes a smaller copy. */
	function pickLogo(file: File | undefined) {
		if (!file) return;
		const pick = ++logoPick.current;
		if (file.size > LOGO_MAX_BYTES) {
			setLogoError("That logo file is too big. Use one under 2 MB.");
			return;
		}
		const reader = new FileReader();
		reader.onload = async () => {
			const href = String(reader.result);
			const readable = await canReadImage(href);
			// Picked again or removed in the meantime: that choice stands.
			if (pick !== logoPick.current) return;
			if (!readable) {
				setLogoError("We couldn't open that image. Try a PNG, JPG or SVG file.");
				return;
			}
			setLogoError(null);
			onChange({ ...latest.current, logo: { href, size: latest.current.logo?.size ?? "medium" } });
		};
		reader.readAsDataURL(file);
	}

	function removeLogo() {
		logoPick.current++;
		onChange({ ...look, logo: null });
	}

	return (
		<>
		<div className="flex gap-2" role="radiogroup" aria-label="Pattern">
			{PATTERNS.map((p) => (
				<button key={p.value} type="button" role="radio" aria-checked={pattern === p.value}
					onClick={() => onChange({ ...look, pattern: p.value })}
					className={`flex h-16 flex-1 flex-col items-center justify-center gap-1.5 rounded-xl transition-colors duration-fast ease-out-quart md:w-16 md:flex-none ${pattern === p.value ? "border-2 border-ink" : "border border-line-strong"}`}>
					<span className={`size-4.5 bg-ink ${p.glyph}`} />
					<span className="text-xs">{p.label}</span>
				</button>
			))}
		</div>
		<div className="flex items-center gap-2" role="radiogroup" aria-label="Colour">
			{QR_COLOURS.map((c) => (
				<button key={c.value} type="button" role="radio" aria-checked={colour === c.value} aria-label={c.name}
					onClick={() => onChange({ ...look, colour: c.value })}
					className={`flex size-11 items-center justify-center rounded-full border-2 transition-colors duration-fast ease-out-quart md:size-9 ${colour === c.value ? "border-ink" : "border-transparent"}`}>
					<span className="size-8 rounded-full ring-1 ring-swatch-edge md:size-6.5" style={{ backgroundColor: c.value }} />
				</button>
			))}
			<label className="ml-1 flex min-h-11 cursor-pointer items-center gap-1.5 text-sm text-muted">
				<input type="color" className="size-6 cursor-pointer" value={colour} onChange={(e) => onChange({ ...look, colour: e.target.value })} />
				Custom
			</label>
		</div>
		{tooLight && (
			<p role="status" className="flex items-start gap-2 rounded-xl bg-warning-tint px-3.5 py-3 text-sm motion-safe:animate-callout-in">
				<WarningCircle size={18} className="mt-px shrink-0 text-warning" />
				{LIGHT_COLOUR_WARNING}
			</p>
		)}
		{logo ? (
			<div className="flex flex-col gap-2.5 rounded-xl border border-line-strong p-3">
				<div className="flex items-center gap-3">
					<img src={logo.href} alt="Your logo" className="size-10 rounded-md object-contain" />
					<span className="flex-1 text-sm">Your logo</span>
					<button type="button" aria-label="Remove logo" onClick={removeLogo} className="flex size-11 items-center justify-center md:size-9">
						<X size={18} />
					</button>
				</div>
				<div className="flex gap-1.5" role="radiogroup" aria-label="Logo size">
					{(Object.keys(LOGO_SIZES) as LogoSize[]).map((size) => (
						<button key={size} type="button" role="radio" aria-checked={logo.size === size}
							className={chip(logo.size === size)} onClick={() => onChange({ ...look, logo: { ...logo, size } })}>{LOGO_LABELS[size]}</button>
					))}
				</div>
			</div>
		) : (
			<label className="flex min-h-12 cursor-pointer items-center justify-between rounded-xl border border-dashed border-line-dashed px-3.5">
				<span className="flex items-center gap-2 text-sm"><UploadSimple size={18} /> Add your logo</span>
				<span className="text-sm text-muted">PNG, JPG or SVG</span>
				<input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="sr-only"
					onChange={(e) => pickLogo(e.target.files?.[0])} />
			</label>
		)}
		{logoError && <p role="alert" className="text-sm text-danger motion-safe:animate-callout-in">{logoError}</p>}
		</>
	);
}
