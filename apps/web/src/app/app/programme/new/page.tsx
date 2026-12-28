import type { Metadata } from "next";
import { ProgrammeEditor } from "@/components/programmes/programme-editor";
import { SiteNav } from "@/components/site-nav";
import { requireUser } from "@/lib/server/session";

export const metadata: Metadata = { title: "New programme · QR Daddy" };

export default async function NewProgrammePage() {
	const user = await requireUser("/app/programme/new");
	return (
		<>
			<SiteNav user={user} page="create" />
			<main className="mx-auto w-full max-w-page px-4 pt-5 md:px-10 md:pt-6">
				<ProgrammeEditor code={null} />
			</main>
		</>
	);
}
