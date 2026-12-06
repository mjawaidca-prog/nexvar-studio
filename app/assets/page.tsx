import { listJobs } from "@/lib/data";
import { AssetsClient } from "@/components/assets/AssetsClient";
import { StudioShell } from "@/components/ui/StudioShell";
import { STUDIO_NAV } from "@/components/ui/studio-nav";

export const dynamic = "force-dynamic";

export default async function AssetsPage() {
  const jobs = await listJobs();
  return (
    <StudioShell navigation={STUDIO_NAV} active="assets">
      <AssetsClient jobs={jobs} />
    </StudioShell>
  );
}
