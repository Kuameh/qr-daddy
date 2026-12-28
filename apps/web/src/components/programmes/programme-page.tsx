import type { Programme } from "@qr-daddy/core";
import { QR_BACKGROUND, contrastRatio } from "@/lib/qr-palette";
import { clockTime, programmeDate, programmeTimes } from "@/lib/programme";
import { readStyle } from "@/lib/qr-style";

// White text on the header needs 4.5:1; a lighter code colour falls back to the sticker's ink.
const MIN_TEXT_CONTRAST = 4.5;

/**
 * The page people see after scanning a programme code. It takes its logo and colour from the code,
 * so there is nothing extra to set. Also drawn as the live preview in the editor, where `programme`
 * may still be missing things.
 */
export function ProgrammePage({ programme, style, logo }: { programme: Programme; style: unknown; logo: string | null }) {
	const { foreground } = readStyle(style);
	const { starts, end } = programmeTimes(programme);
	const details = [
		programme.date && programmeDate(programme.date),
		starts.length > 0 && `${clockTime(starts[0])} to ${clockTime(end)}`,
		programme.venue,
	].filter(Boolean);
	const frame = "mx-auto w-full max-w-170 px-4 @2xl:px-6";

	return (
		<div className="@container bg-surface text-ink">
			{(logo || programme.organiser) && (
				<div className={`${frame} flex items-center gap-3 py-3.5`}>
					{logo && <img src={logo} alt="" className="h-10 w-auto max-w-28 rounded-md bg-sticker object-contain p-0.5" />}
					{programme.organiser && <span className="text-base font-medium">{programme.organiser}</span>}
				</div>
			)}
			<header className="bg-sticker-edge text-on-accent" style={contrastRatio(foreground, QR_BACKGROUND) >= MIN_TEXT_CONTRAST ? { backgroundColor: foreground } : undefined}>
				<div className={`${frame} flex flex-col gap-3 py-8`}>
					<p className="text-sm">Programme</p>
					<h1 className="font-display text-2xl text-balance break-words @2xl:text-display-md">{programme.title || "Your programme's title"}</h1>
					{details.length > 0 && <ul className="flex flex-col gap-0.5 text-base">{details.map((line) => <li key={String(line)}>{line}</li>)}</ul>}
				</div>
			</header>
			<ol className={`${frame} py-2`}>
				{programme.items.map((item, i) => (
					<li key={i} className={`-mx-2 flex gap-4 border-b border-line px-2 py-4 last:border-b-0 ${item.highlight ? "bg-chip" : ""}`}>
						<div className="flex w-20 shrink-0 flex-col gap-0.5">
							<time className="text-base font-medium tabular-nums">{clockTime(starts[i])}</time>
							<span className="text-sm text-ink-soft">{item.minutes} min</span>
						</div>
						<div className="flex min-w-0 flex-1 flex-col gap-1">
							<h2 className={`break-words ${item.highlight ? "font-display text-step" : "text-base font-medium"}`}>{item.title || "What happens"}</h2>
							{item.lead && <p className="text-sm break-words text-ink-soft">{item.lead}</p>}
						</div>
					</li>
				))}
			</ol>
		</div>
	);
}
