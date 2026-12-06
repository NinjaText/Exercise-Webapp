import { getCurrentUser } from "@/lib/current-user";
import { hiddenSettingsTabHrefs, TEMPORARILY_HIDDEN_HREFS } from "@/lib/org-capabilities";
import { getCapabilitiesForUser } from "@/lib/org-capabilities.server";
import { isHouseCoach } from "@/lib/services/house-coach.service";
import { PageShell } from "@/components/shared/page-shell";
import { SettingsHeader } from "@/components/settings/settings-header";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  // House coaches never pay, so their Billing tab is hidden like the nav link;
  // they also lose the Account tab (shared login, admin-managed).
  const hiddenHrefs = [
    ...hiddenSettingsTabHrefs(await getCapabilitiesForUser(user), {
      houseCoach: await isHouseCoach(user),
    }),
    ...TEMPORARILY_HIDDEN_HREFS,
  ];

  return (
    // Same width and left edge as every other platform page (UI standard 13);
    // the tab body caps its own card column (SettingsPanels) for readable forms.
    <PageShell>
      <SettingsHeader role={user.role} hiddenHrefs={hiddenHrefs} />
      {children}
    </PageShell>
  );
}
