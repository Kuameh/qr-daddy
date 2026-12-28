import { getPublicProgramme } from "@qr-daddy/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ProgrammePage } from "@/components/programmes/programme-page";
import { coreDeps } from "@/lib/server/cloudflare";

const load = cache(async (slug: string) => getPublicProgramme(await coreDeps(), slug));

// Anyone with the link can open it, but it is shared by code, not found by searching. The title says
// what the page is, so a tab or link preview can't pass for one of QR Daddy's own pages.
export async function generateMetadata({ params }: PageProps<"/p/[slug]">): Promise<Metadata> {
	const found = await load((await params).slug);
	return { title: found ? `${found.programme.title} · Programme` : "Programme not found", description: found ? "Order of events" : undefined, robots: { index: false } };
}

export default async function PublicProgrammePage({ params }: PageProps<"/p/[slug]">) {
	const found = await load((await params).slug);
	if (!found) notFound();
	return (
		<div className="flex min-h-dvh flex-col bg-surface">
			<main className="flex-1"><ProgrammePage {...found} /></main>
			<footer className="border-t border-line px-4 py-5 text-center text-sm text-ink-soft">
				Made with <a href="/" className="inline-flex min-h-11 items-center font-medium text-ink underline underline-offset-4">QR Daddy</a>
			</footer>
		</div>
	);
}
