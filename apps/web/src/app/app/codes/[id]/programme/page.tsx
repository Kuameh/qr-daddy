import { getCode, getProgramme } from "@qr-daddy/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProgrammeEditor } from "@/components/programmes/programme-editor";
import { SiteNav } from "@/components/site-nav";
import { coreDeps } from "@/lib/server/cloudflare";
import { requireUser } from "@/lib/server/session";

export const metadata: Metadata = { title: "Edit programme · QR Daddy" };

export default async function EditProgrammePage({ params }: PageProps<"/app/codes/[id]/programme">) {
	const { id } = await params;
	const user = await requireUser(`/app/codes/${id}/programme`);
	const deps = await coreDeps();
	const [code, programme] = await Promise.all([getCode(deps, user.id, id), getProgramme(deps, user.id, id)]);
	if (!code || !programme) notFound();
	return (
		<>
			<SiteNav user={user} page="codes" />
			<main className="mx-auto w-full max-w-page px-4 pt-5 md:px-10 md:pt-6">
				<ProgrammeEditor code={code} programme={programme} />
			</main>
		</>
	);
}
