import type { ReactNode } from "react";

export function StepHeading({ n, children }: { n: number; children: ReactNode }) {
	return (
		<h2 className="flex items-center gap-2.5">
			<span className="flex size-7 items-center justify-center rounded-full bg-ink font-display text-sm text-surface">{n}</span>
			<span className="font-display text-step">{children}</span>
		</h2>
	);
}
