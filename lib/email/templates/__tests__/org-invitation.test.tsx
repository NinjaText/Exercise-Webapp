import { describe, it, expect } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OrgInvitationEmail } from "../org-invitation";

describe("OrgInvitationEmail", () => {
  it("renders org name, inviter and the accept href", () => {
    const html = renderToStaticMarkup(
      <OrgInvitationEmail
        orgName="Pine Valley"
        inviterName="Coach Kim"
        inviteeFirstName="Sam"
        acceptUrl="https://app.test/invite/abc"
        expiresInDays={30}
      />
    );
    expect(html).toContain("Pine Valley");
    expect(html).toContain("Coach Kim");
    expect(html).toContain("Hi Sam,");
    expect(html).toContain('href="https://app.test/invite/abc"');
    expect(html).toContain("Accept invitation");
    expect(html).toContain("30 days");
  });

  it("falls back when inviter and first name are unknown", () => {
    const html = renderToStaticMarkup(
      <OrgInvitationEmail orgName="Pine Valley" inviterName={null} inviteeFirstName={null}
        acceptUrl="https://app.test/invite/abc" expiresInDays={30} />
    );
    expect(html).toContain("Hello,");
    expect(html).toContain("You have been invited to join Pine Valley.");
  });
});
