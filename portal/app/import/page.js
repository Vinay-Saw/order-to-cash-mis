import Shell from "@/components/Shell";
import { getUser, can } from "@/lib/auth";
import { IMPORTERS } from "@/lib/importers";
import ImportClient from "./ImportClient";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const user = await getUser();
  const options = Object.entries(IMPORTERS)
    .filter(([, imp]) => can(user, imp.area))
    .map(([key, imp]) => ({ key, label: imp.label, columns: imp.columns, help: imp.help }));
  return (
    <Shell>
      <h1>Bulk import</h1>
      <p className="sub">Upload many records at once from Excel or CSV. Every row is checked first. You see the problems row by row,
        and only valid rows are saved, all in one transaction. Imported records are tagged <span className="tag">import</span> and audited.</p>
      <ImportClient options={options} />
    </Shell>
  );
}
